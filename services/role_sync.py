"""Сверка Discord-ролей <-> панельных прав (admin/recruiter).

Источники истины:
- Привязки Discord-роль -> панельная роль: guild_settings
  (panel_admin_role_ids, panel_recruiter_role_ids, через запятую).
  Читаются из API панели, при недоступности - локально.
- permissions.granted_by = 'discord-sync' - автоназначенные (снимаются
  при потере Discord-роли). Остальные (ручные) - не трогаем.
- Ручные admin/recruiter без Discord-роли бот пытается выдать сам
  (по первой привязанной роли); нет прав - пишет в bot_logs + audit.
"""
import asyncio
import json
import os
import urllib.parse

import discord

from database import execute, fetch_all, fetch_one, get_setting, set_setting
from services.api_http import api_call, api_delete, api_get, api_post

API_URL = os.getenv("PANEL_API_URL", "https://melancholia-api.sasha75077.workers.dev").rstrip("/")
SYNC_SECRET = os.getenv("PANEL_SYNC_SECRET", "")

ADMIN_KEY = "panel_admin_role_ids"
RECRUIT_KEY = "panel_recruiter_role_ids"
SYNC_MARK = "discord-sync"


def _parse_ids(s):
    return [x.strip() for x in (s or "").split(",") if x.strip().isdigit()]


def _api_get(path):
    # gzip + повтор на свежем соединении живут в services/api_http.py
    return api_get(path)


def _api_post(path, payload, method="POST"):
    # Некоторые вызовы шлют PUT (панели), поэтому метод пробрасывается
    return api_call(method, path, payload)


def _api_delete(path):
    return api_delete(path)


async def bot_log(bot, guild_id, message, level="error", source="role-sync"):
    """Лог овнеру: в D1 (видно на сайте) + в audit-канал Discord."""
    try:
        await asyncio.to_thread(_api_post, f"/guilds/{guild_id}/bot-logs",
                                {"level": level, "source": source, "message": message})
    except Exception as e:
        print(f"[role-sync] warn log api: {e}")
    try:
        guild = bot.get_guild(int(guild_id))
        if guild is None:
            return
        ch_id = await get_setting("audit_log_channel_id", guild_id)
        if not ch_id:
            return
        channel = guild.get_channel(int(ch_id))
        if channel is None:
            return
        color = 0xE74C3C if level == "error" else 0x2ECC71
        embed = discord.Embed(title="🔐 Роли панели", description=message[:4000], color=color)
        await channel.send(embed=embed)
    except Exception as e:
        print(f"[role-sync] warn log audit: {e}")


async def pull_remote_state(guild_id):
    """Подтянуть настройки/модули с сайта в локальную БД."""
    applied = 0
    try:
        data = await asyncio.to_thread(_api_get, f"/guilds/{guild_id}/settings")
    except Exception as e:
        print(f"[role-sync] warn pull settings: {e}")
        return 0
    remote = (data or {}).get("settings", {}) or {}
    remote_updated = (data or {}).get("updated_at", {}) or {}
    if remote:
        local_rows = await fetch_all(
            "SELECT setting_key, setting_value, updated_at FROM guild_settings WHERE guild_id = ?",
            (guild_id,),
        )
        local = {r["setting_key"]: r for r in local_rows}
        for key, value in remote.items():
            if value is None:
                continue
            cur = local.get(key)
            r_updated = str(remote_updated.get(key) or "")
            l_updated = str((cur or {}).get("updated_at") or "")
            if cur is None or (r_updated and r_updated >= l_updated):
                if cur is None or str(cur.get("setting_value") or "") != str(value):
                    await execute(
                        """INSERT INTO guild_settings (guild_id, setting_key, setting_value, updated_at)
                           VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                           ON CONFLICT(guild_id, setting_key) DO UPDATE SET
                               setting_value = excluded.setting_value,
                               updated_at = CURRENT_TIMESTAMP""",
                        (guild_id, key, str(value)),
                    )
                    applied += 1
    try:
        mdata = await asyncio.to_thread(_api_get, f"/guilds/{guild_id}/modules")
    except Exception as e:
        print(f"[role-sync] warn pull modules: {e}")
        return applied
    for m in (mdata or {}).get("modules", []) or []:
        try:
            await execute(
                """INSERT INTO guild_modules (guild_id, module_name, is_enabled)
                   VALUES (?, ?, ?)
                   ON CONFLICT(guild_id, module_name) DO UPDATE SET is_enabled = ?""",
                (guild_id, m["module_name"], 1 if m["is_enabled"] else 0,
                 1 if m["is_enabled"] else 0),
            )
        except Exception as e:
            print(f"[role-sync] warn pull module {m}: {e}")
    return applied


async def get_mapping(guild_id):
    """{admin_ids: [...], recruit_ids: [...]} - API приоритет, локально fallback."""
    remote = {}
    try:
        data = await asyncio.to_thread(_api_get, f"/guilds/{guild_id}/settings")
        remote = (data or {}).get("settings", {}) or {}
    except Exception as e:
        print(f"[role-sync] warn settings api: {e}")
    if ADMIN_KEY in remote or RECRUIT_KEY in remote:
        return {
            "admin_ids": _parse_ids(remote.get(ADMIN_KEY, "")),
            "recruit_ids": _parse_ids(remote.get(RECRUIT_KEY, "")),
        }
    rows = await fetch_all(
        "SELECT setting_key, setting_value FROM guild_settings WHERE guild_id = ? AND setting_key IN (?, ?)",
        (guild_id, ADMIN_KEY, RECRUIT_KEY),
    )
    local = {r["setting_key"]: r["setting_value"] for r in rows}
    return {
        "admin_ids": _parse_ids(local.get(ADMIN_KEY, "")),
        "recruit_ids": _parse_ids(local.get(RECRUIT_KEY, "")),
    }


def _desired(role_ids, mapping):
    if role_ids & set(mapping["admin_ids"]):
        return "admin"
    if role_ids & set(mapping["recruit_ids"]):
        return "recruiter"
    return None


async def _api_grant(guild_id, discord_id, role):
    try:
        await asyncio.to_thread(
            _api_post, f"/guilds/{guild_id}/permissions",
            {"discord_id": discord_id, "role": role, "granted_by": SYNC_MARK},
        )
    except Exception as e:
        print(f"[role-sync] warn api grant: {e}")


async def _api_revoke_synced(guild_id, discord_id):
    try:
        await asyncio.to_thread(
            _api_delete, f"/guilds/{guild_id}/permissions/{discord_id}?only_synced=1"
        )
    except Exception as e:
        print(f"[role-sync] warn api revoke: {e}")


async def reconcile_member(bot, guild, member):
    """Сверить одного участника. Возвращает True если что-то менялось."""
    if member.bot:
        return False
    guild_id = str(guild.id)
    discord_id = str(member.id)
    try:
        from cogs.ranks import ensure_user
        await ensure_user(discord_id, guild_id)
    except Exception as e:
        print(f"[role-sync] warn ensure_user: {e}")
    mapping = await get_mapping(guild_id)
    if not mapping["admin_ids"] and not mapping["recruit_ids"]:
        return False  # привязки не настроены

    role_ids = {str(r.id) for r in member.roles}
    desired = _desired(role_ids, mapping)
    row = await fetch_one(
        "SELECT role, granted_by FROM permissions WHERE guild_id = ? AND discord_id = ?",
        (guild_id, discord_id),
    )
    changed = False

    if desired:
        if not row or row["role"] != desired or row["granted_by"] != SYNC_MARK:
            await execute(
                """INSERT INTO permissions (guild_id, discord_id, role, granted_by)
                   VALUES (?, ?, ?, 'discord-sync')
                   ON CONFLICT(guild_id, discord_id) DO UPDATE SET role = ?, granted_by = 'discord-sync'""",
                (guild_id, discord_id, desired, desired),
            )
            await _api_grant(guild_id, discord_id, desired)
            changed = True
    else:
        if row and row["granted_by"] == SYNC_MARK:
            await execute(
                "DELETE FROM permissions WHERE guild_id = ? AND discord_id = ? AND granted_by = 'discord-sync'",
                (guild_id, discord_id),
            )
            await _api_revoke_synced(guild_id, discord_id)
            changed = True
            return changed

    # Ручные admin/recruiter: Discord-роль должна быть, выдаем сами
    current = await fetch_one(
        "SELECT role, granted_by FROM permissions WHERE guild_id = ? AND discord_id = ?",
        (guild_id, discord_id),
    )
    if current and current["role"] in ("admin", "recruiter") and (current["granted_by"] or "") != SYNC_MARK:
        want_ids = mapping["admin_ids"] if current["role"] == "admin" else mapping["recruit_ids"]
        if not want_ids:
            await bot_log(bot, guild_id,
                          f"У {member} ({discord_id}) панельная роль {current['role']}, "
                          f"но привязка Discord-роли не настроена ({ADMIN_KEY if current['role'] == 'admin' else RECRUIT_KEY}).")
        elif not (role_ids & set(want_ids)):
            role_obj = guild.get_role(int(want_ids[0]))
            if role_obj is None:
                await bot_log(bot, guild_id, f"Привязанная роль {want_ids[0]} не найдена на сервере.")
            else:
                try:
                    await member.add_roles(role_obj, reason=f"Панельная роль {current['role']}")
                    changed = True
                except discord.Forbidden:
                    await bot_log(bot, guild_id,
                                  f"Нет прав выдать Discord-роль {role_obj.name} пользователю {member} ({discord_id}). "
 f"Проверь иерархию ролей и право Manage Roles у бота.")
                except Exception as e:
                    await bot_log(bot, guild_id, f"Не смог выдать роль {member} ({discord_id}): {e}")
    return changed


async def reconcile_guild(bot, guild):
    mapping = await get_mapping(str(guild.id))
    if not mapping["admin_ids"] and not mapping["recruit_ids"]:
        return 0
    try:
        members = list(guild.members) or [m async for m in guild.fetch_members(limit=None)]
    except Exception as e:
        print(f"[role-sync] warn members {guild.id}: {e}")
        return 0
    changed = 0
    for member in members:
        try:
            if await reconcile_member(bot, guild, member):
                changed += 1
        except Exception as e:
            print(f"[role-sync] warn {member.id}: {e}")
    if changed:
        print(f"[role-sync] {guild.name}: {changed} изменений")
    return changed


SITE_TO_LOCAL_STATUS = {"pending": "PENDING", "approved": "APPROVED", "rejected": "REJECTED"}


async def poll_site_bonus(bot=None):
    """Забрать премии с сайта в локальную БД (черновики)."""
    global _POLL_BOT
    _POLL_BOT = bot
    if not SYNC_SECRET:
        return
    try:
        guilds = await fetch_all("SELECT guild_id FROM guilds WHERE is_active = 1")
    except Exception as e:
        print(f"[bonus-poll] warn guilds: {e}")
        return
    for g in guilds:
        gid = str(g["guild_id"])
        try:
            await _poll_guild_bonus(gid)
        except Exception as e:
            print(f"[bonus-poll] warn {gid}: {e}")


async def _poll_guild_bonus(guild_id: str):
    # Все изменения с сайта (без фильтра статуса): новые заявки + решения.
    cursor = await get_setting("bonus_poll_cursor", guild_id) or "1970-01-01 00:00:00"
    try:
        data = await asyncio.to_thread(
            _api_get, f"/guilds/{guild_id}/bonus?since={urllib.parse.quote(cursor)}")
    except Exception as e:
        print(f"[bonus-poll] warn api: {e}")
        return
    rows = data if isinstance(data, list) else []
    newest = cursor
    for r in rows:
        try:
            ts = str(r.get("updated_at") or r.get("created_at") or "")
            if ts > newest:
                newest = ts
            if not r.get("id"):
                continue
            site_id = int(r["id"])
            site_status = str(r.get("status") or "pending").lower()
            local = await fetch_one("SELECT * FROM bonus_reports WHERE site_id = ?", (site_id,))
            if local is None:
                # Строка создана ботом и уже уполовинена на сайт: ищем по external_id
                ext = str(r.get("external_id") or "")
                if ext and not ext.startswith("site:") and ext.isdigit():
                    local = await fetch_one(
                        "SELECT * FROM bonus_reports WHERE report_id = ?", (int(ext),))
                    if local is not None:
                        try:
                            await execute(
                                "UPDATE bonus_reports SET site_id = ? WHERE report_id = ?",
                                (site_id, int(ext)))
                            local = await fetch_one(
                                "SELECT * FROM bonus_reports WHERE report_id = ?", (int(ext),))
                        except Exception:
                            pass
            week = str(r.get("reason") or "")
            ws, we = (week.split("..") + ["", ""])[:2]
            if not ws:
                ws, we = (r.get("week_start") or ""), (r.get("week_end") or "")
            if local is None:
                local_status = {"approved": "APPROVED", "rejected": "REJECTED"}.get(
                    site_status, "NEW")
                await execute(
                    """INSERT INTO bonus_reports
                       (guild_id, discord_id, week_start, week_end, total_amount,
                        contracts_json, submitted_at, status, site_id)
                       VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)""",
                    (guild_id, str(r.get("recipient_discord_id") or r.get("discord_id")),
                     ws, we, float(r.get("amount") or 0),
                     r.get("contracts_json") or "[]", local_status, site_id),
                )
                rep = await fetch_one(
                    "SELECT report_id FROM bonus_reports WHERE site_id = ?", (site_id,))
                if not rep:
                    continue
                local_rid = int(rep["report_id"])
                if site_status == "pending":
                    await _post_bonus_panel(_POLL_BOT, guild_id, local_rid,
                                            str(r.get("recipient_discord_id") or r.get("discord_id")),
                                            ws, we, site_id)
                else:
                    await _post_bonus_decided(_POLL_BOT, guild_id, local_rid,
                                              str(r.get("recipient_discord_id") or r.get("discord_id")),
                                              ws, we, site_id, site_status,
                                              float(r.get("amount") or 0))
                continue
            # Зеркало решения с сайта: правим локальный статус и гасим кнопки
            local_st = str(local.get("status") or "NEW").upper()
            want = {"pending": "NEW", "approved": "APPROVED",
                    "rejected": "REJECTED"}.get(site_status, "NEW")
            if want != local_st and want in ("APPROVED", "REJECTED"):
                try:
                    await execute(
                        """UPDATE bonus_reports
                           SET status = ?, decision = ?, total_amount = ?
                           WHERE report_id = ?""",
                        (want, want, float(r.get("amount") or local.get("total_amount") or 0),
                         int(local["report_id"])),
                    )
                except Exception:
                    pass
                await _edit_bonus_panel_to_decided(
                    _POLL_BOT, guild_id, int(local["report_id"]), want)
        except Exception as e:
            print(f"[bonus-poll] warn row: {e}")
    if newest != cursor:
        await set_setting("bonus_poll_cursor", newest, guild_id)


async def _edit_bonus_panel_to_decided(bot, guild_id: str, report_id: int, decided: str):
    """После решения на сайте: обновить эмбед в Discord и убрать кнопки."""
    if bot is None:
        return
    try:
        from cogs.admin_panel import update_bonus_audit_message
        await update_bonus_audit_message(bot, report_id)
        row = await fetch_one(
            "SELECT audit_channel_id, audit_msg_id FROM bonus_reports WHERE report_id = ?",
            (report_id,))
        if not row or not row.get("audit_channel_id") or not row.get("audit_msg_id"):
            return
        try:
            ch = bot.get_channel(int(row["audit_channel_id"]))
            if ch is None:
                ch = await bot.fetch_channel(int(row["audit_channel_id"]))
            msg = await ch.fetch_message(int(row["audit_msg_id"]))
            await msg.edit(view=None)
        except Exception:
            pass
    except Exception as e:
        print(f"[bonus-poll] warn decided edit: {e}")


async def _post_bonus_decided(bot, guild_id: str, report_id: int, discord_id: str,
                              week_start: str, week_end: str,
                              site_id: int, site_status: str, amount: float):
    """Уже решенная на сайте премия: информационный пост без кнопок."""
    if bot is None:
        return
    try:
        guild = bot.get_guild(int(guild_id))
        if guild is None:
            return
        ch_id = await get_setting("bonus_log_channel_id", guild_id)
        if not ch_id:
            ch_id = await get_setting("bonus_channel_id")
        if not ch_id:
            return
        channel = guild.get_channel(int(ch_id))
        if channel is None:
            try:
                channel = await guild.fetch_channel(int(ch_id))
            except Exception:
                return
        decided = (site_status or "").lower() == "approved"
        color = 0x2ECC71 if decided else 0xE74C3C
        title = (f"✅ Премия #{report_id} (сайт #{site_id}) принята на сайте"
                 if decided else f"❌ Премия #{report_id} (сайт #{site_id}) отклонена на сайте")
        embed = discord.Embed(title=title, color=color)
        embed.add_field(name="Пользователь", value=f"<@{discord_id}>", inline=True)
        embed.add_field(name="Неделя", value=f"{week_start} — {week_end}", inline=True)
        embed.add_field(name="Итого", value=str(round(float(amount or 0), 2)), inline=True)
        msg = await channel.send(embed=embed)
        try:
            await execute(
                "UPDATE bonus_reports SET audit_channel_id=?, audit_msg_id=? WHERE report_id=?",
                (str(channel.id), str(msg.id), report_id),
            )
        except Exception:
            pass
    except Exception as e:
        print(f"[bonus-poll] warn decided panel: {e}")


_POLL_BOT = None


async def _post_bonus_panel(bot, guild_id: str, report_id: int, discord_id: str,
                            week_start: str, week_end: str, site_id: int = 0):
    """Панелька премии с сайта в бонус-канал: принять/отклонить, без кнопки Назад."""
    if bot is None:
        return
    try:
        from cogs.admin_panel import BonusActionView
        guild = bot.get_guild(int(guild_id))
        if guild is None:
            return
        ch_id = await get_setting("bonus_log_channel_id", guild_id)
        if not ch_id:
            ch_id = await get_setting("bonus_channel_id")
        if not ch_id:
            return
        channel = guild.get_channel(int(ch_id))
        if channel is None:
            try:
                channel = await guild.fetch_channel(int(ch_id))
            except Exception:
                return
        site_tag = f" (сайт #{site_id})" if site_id else " (с сайта)"
        embed = discord.Embed(title=f"💰 Премия #{report_id}{site_tag}", color=0x9B59B6)
        embed.add_field(name="Пользователь", value=f"<@{discord_id}>", inline=True)
        embed.add_field(name="Неделя", value=f"{week_start} — {week_end}", inline=True)
        try:
            from cogs.admin_panel import calc_live_sums
            sums = await calc_live_sums(discord_id, week_start, week_end)
            contracts_sum = float(sums.get("contracts_sum") or 0)
            rank_sum = float(sums.get("rank_bonus_sum") or 0)
            tuning_sum = float(sums.get("tuning_rank_bonus_sum") or 0)
            live_total = float(sums.get("live_total") or 0)
            embed.add_field(name="Контракты", value=str(round(contracts_sum, 2)), inline=True)
            embed.add_field(name="Надбавка за ранг", value=str(round(rank_sum, 2)), inline=True)
            embed.add_field(name="Надбавка за тюнинг", value=str(round(tuning_sum, 2)), inline=True)
            embed.add_field(name="Итого (live)", value=str(round(live_total, 2)), inline=False)
        except Exception as e:
            print(f"[bonus-poll] warn sums: {e}")
        view = BonusActionView(report_id)
        for item in list(view.children):
            if getattr(item, "custom_id", "") == "bonus:back":
                view.remove_item(item)
        msg = await channel.send(embed=embed, view=view)
        try:
            await execute(
                "UPDATE bonus_reports SET audit_channel_id=?, audit_msg_id=? WHERE report_id=?",
                (str(channel.id), str(msg.id), report_id),
            )
        except Exception:
            pass
    except Exception as e:
        print(f"[bonus-poll] warn panel: {e}")


async def poll_panel_tasks(bot):
    """Забрать задачи постинга панелей с сайта и выполнить."""
    if bot is None or not SYNC_SECRET:
        return
    try:
        tasks = await asyncio.to_thread(_api_get, "/panels/tasks/pending")
    except Exception as e:
        print(f"[panels] warn fetch: {e}")
        return
    for t in tasks or []:
        try:
            result = await _execute_panel_task(bot, t)
            await asyncio.to_thread(
                _api_post, f"/panels/tasks/{t['id']}",
                {"status": "done", "result": result}, "PUT")
        except Exception as e:
            print(f"[panels] warn exec {t.get('id')}: {e}")
            try:
                await asyncio.to_thread(
                    _api_post, f"/panels/tasks/{t['id']}",
                    {"status": "error", "result": str(e)[:500]}, "PUT")
            except Exception:
                pass


async def _execute_panel_task(bot, t):
    from database import set_setting as _set
    guild = bot.get_guild(int(t["guild_id"]))
    if guild is None:
        raise RuntimeError("guild not found")
    channel = guild.get_channel(int(t["channel_id"]))
    if channel is None:
        try:
            channel = await guild.fetch_channel(int(t["channel_id"]))
        except Exception:
            raise RuntimeError("channel not found")
    if t["panel_type"] == "admin_hub":
        from cogs.admin_panel import build_admin_hub_embed, AdminHubView
        embed = await build_admin_hub_embed(guild)
        msg = await channel.send(embed=embed, view=AdminHubView())
        try:
            await msg.pin()
        except Exception:
            pass
        await _set("admin_hub_channel_id", str(channel.id), str(guild.id))
        await _set("admin_hub_message_id", str(msg.id), str(guild.id))
        return f"admin_hub posted {msg.jump_url}"
    if t["panel_type"] == "family":
        from cogs.applications import ApplicationsCog, ApplyPanelView
        from services.public_panel_embed import build_family_panel_embed
        cog = bot.get_cog("ApplicationsCog")
        if cog is None:
            raise RuntimeError("ApplicationsCog not loaded")
        embed = await build_family_panel_embed(
            guild, t.get("title"), t.get("description"), t.get("image_url"))
        msg = await channel.send(embed=embed, view=ApplyPanelView(cog))
        try:
            await msg.pin()
        except Exception:
            pass
        await _set("family_panel_channel_id", str(channel.id), str(guild.id))
        await _set("family_panel_message_id", str(msg.id), str(guild.id))
        return f"family posted {msg.jump_url}"
    else:
        from services.public_panel_embed import build_public_panel_embed
        from views.public_profile_panel import PublicProfilePanelView
        embed = await build_public_panel_embed(guild)
        msg = await channel.send(embed=embed, view=PublicProfilePanelView())
        try:
            await msg.pin()
        except Exception:
            pass
        await _set("profile_panel_channel_id", str(channel.id), str(guild.id))
        await _set("profile_panel_message_id", str(msg.id), str(guild.id))
        return f"profile posted {msg.jump_url}"


async def push_users(guild_id: str):
    if not SYNC_SECRET:
        return 0
    try:
        rows = await fetch_all(
            """SELECT discord_id, static, current_rank_id, family_total, tuning_total, surname_changed
               FROM users WHERE guild_id = ?""", (guild_id,))
    except Exception as e:
        print(f"[users-push] warn fetch: {e}")
        return 0
    if not rows:
        return 0
    try:
        await asyncio.to_thread(
            _api_post, f"/guilds/{guild_id}/users/sync",
            {"users": [{
                "discord_id": r["discord_id"],
                "static": r.get("static"),
                "current_rank_id": r.get("current_rank_id"),
                "family_total": int(r.get("family_total") or 0),
                "tuning_total": int(r.get("tuning_total") or 0),
                "surname_changed": int(r.get("surname_changed") or 0),
            } for r in rows]})
        return len(rows)
    except Exception as e:
        print(f"[users-push] warn api: {e}")
        return 0


async def push_promo_credits(guild_id: str):
    """Засчитанные в повышение контракты → D1 (для сайта)."""
    if not SYNC_SECRET:
        return 0
    try:
        rows = await fetch_all(
            """SELECT id, discord_id, credit_day, credit_kind, contract_type, contract_id,
                      voided, voided_reason, created_at
               FROM promo_credits WHERE guild_id = ? OR guild_id IS NULL OR guild_id = ''
               ORDER BY id ASC LIMIT 5000""", (guild_id,))
    except Exception as e:
        print(f"[promo-credits] warn fetch: {e}")
        return 0
    credits = [{
        "id": r["id"], "discord_id": r["discord_id"], "credit_day": r["credit_day"],
        "credit_kind": r["credit_kind"], "contract_type": r["contract_type"],
        "contract_id": r["contract_id"], "voided": int(r.get("voided") or 0),
        "voided_reason": r.get("voided_reason"), "created_at": r.get("created_at"),
    } for r in rows or []]
    for i in range(0, len(credits), 200):
        try:
            await asyncio.to_thread(
                _api_post, f"/guilds/{guild_id}/promo-credits/sync",
                {"credits": credits[i:i + 200]})
        except Exception as e:
            print(f"[promo-credits] warn api: {e}")
            break
    return len(credits)


async def poll_site_promotions(bot=None):
    """Подхватить отчёты и решения с сайта (аналог poll_site_bonus)."""
    global _POLL_BOT
    _POLL_BOT = bot
    if not SYNC_SECRET or bot is None:
        return
    try:
        guilds = await fetch_all("SELECT guild_id FROM guilds WHERE is_active = 1")
    except Exception as e:
        print(f"[promo-poll] warn guilds: {e}")
        return
    for g in guilds:
        gid = str(g["guild_id"])
        guild = bot.get_guild(int(gid)) if gid.isdigit() else None
        if guild is None and gid.isdigit():
            try:
                guild = await bot.fetch_guild(int(gid))
            except Exception:
                pass
        if guild is None:
            continue
        cursor = await get_setting("promo_poll_cursor", gid) or "1970-01-01 00:00:00"
        try:
            data = await asyncio.to_thread(
                _api_get, f"/guilds/{gid}/promotion-reports?since={urllib.parse.quote(cursor)}")
        except Exception as e:
            print(f"[promo-poll] warn api {gid}: {e}")
            continue
        rows = (data or {}).get("reports", []) if isinstance(data, dict) else []
        newest = cursor
        for r in rows or []:
            ts = str(r.get("updated_at") or r.get("created_at") or "")
            if ts > newest:
                newest = ts
            ext = str(r.get("external_id") or "")
            site_id = int(r.get("id") or 0)
            status = str(r.get("status") or "pending").lower()
            if ext.startswith("site:"):
                local = await fetch_one(
                    "SELECT report_id, status, msg_id, taken_by FROM promotion_reports WHERE site_external_id = ?",
                    (ext,))
                if local is None:
                    try:
                        await execute(
                            """INSERT INTO promotion_reports
                               (guild_id, discord_id, from_rank_id, to_rank_id, system_type,
                                submitted_at, status, site_external_id, contracts_json)
                               VALUES (?, ?, ?, ?, ?, datetime('now'), 'NEW', ?, ?)""",
                            (gid, str(r.get("discord_id")),
                             int(r.get("from_rank_id") or 0) or None,
                             int(r.get("to_rank_id") or 0) or None,
                             str(r.get("system_type") or "main"), ext,
                             str(r.get("contracts_json") or "[]")))
                    except Exception as e:
                        print(f"[promo-poll] insert warn {gid}: {e}")
                        continue
                    local = await fetch_one(
                        "SELECT report_id, status, msg_id, taken_by FROM promotion_reports WHERE site_external_id = ?",
                        (ext,))
                if not local:
                    continue
                if status not in ("pending", "approved", "rejected"):
                    continue
                # Взятие/решение с сайта синхронизируем в bot.db,
                # чтобы Discord-ембед и кнопки показывали актуальное состояние.
                site_taker = str(r.get("taken_by") or "")
                if site_taker and site_taker != str(local.get("taken_by") or ""):
                    try:
                        await execute(
                            "UPDATE promotion_reports SET taken_by = ?, status = 'TAKEN' WHERE report_id = ?",
                            (site_taker, int(local["report_id"])))
                    except Exception as e:
                        print(f"[promo-poll] taker warn {gid}: {e}")
                if status == "pending" and not local.get("msg_id"):
                    try:
                        from cogs.admin_panel import post_promo_report_message
                        await post_promo_report_message(bot, int(local["report_id"]))
                    except Exception as e:
                        print(f"[promo-poll] post warn {gid}: {e}")
                elif status in ("approved", "rejected") and str(local["status"]).upper() in ("NEW", "TAKEN"):
                    try:
                        from cogs.admin_panel import apply_site_promo_decision
                        await apply_site_promo_decision(
                            bot, gid, int(local["report_id"]), status,
                            str(r.get("reviewed_by") or ""), str(r.get("reason") or ""))
                    except Exception as e:
                        print(f"[promo-poll] decision warn {gid}: {e}")
            elif ext.isdigit() and r.get("pending_bot_sync") and status in ("approved", "rejected"):
                local = await fetch_one(
                    "SELECT report_id, status FROM promotion_reports WHERE report_id = ?",
                    (int(ext),))
                if local and str(local["status"]).upper() in ("NEW", "TAKEN"):
                    try:
                        from cogs.admin_panel import apply_site_promo_decision
                        await apply_site_promo_decision(
                            bot, gid, int(local["report_id"]), status,
                            str(r.get("reviewed_by") or ""), str(r.get("reason") or ""))
                    except Exception as e:
                        print(f"[promo-poll] discord decision warn {gid}: {e}")
        if newest > cursor:
            try:
                await set_setting("promo_poll_cursor", newest, gid)
            except Exception as e:
                print(f"[promo-poll] cursor warn {gid}: {e}")


SQLITE_INT_MAX = 9223372036854775807


def _sq_int(v, default: int = 0) -> int:
    """Привести к int и ужать до диапазона SQLite INTEGER.

    На сайте для «недостижимых» рангов ставят огромные заглушки
    (например 1e20), которые не влезают в 64-битный INTEGER и роняли
    вставку с ошибкой «Python int too large to convert to SQLite INTEGER».
    """
    try:
        n = int(v)
    except (TypeError, ValueError):
        return default
    if n > SQLITE_INT_MAX:
        return SQLITE_INT_MAX
    if n < -SQLITE_INT_MAX:
        return -SQLITE_INT_MAX
    return n


async def pull_ranks(guild_id: str):
    """Лестница рангов и требования с сайта в локальную БД (полная замена)."""
    if not SYNC_SECRET:
        return
    try:
        data = await asyncio.to_thread(_api_get, f"/guilds/{guild_id}/ranks")
    except Exception as e:
        print(f"[ranks-pull] warn ranks: {e}")
        return
    try:
        req = await asyncio.to_thread(_api_get, f"/guilds/{guild_id}/requirements")
    except Exception as e:
        print(f"[ranks-pull] warn req: {e}")
        return
    try:
        await execute("DELETE FROM ranks WHERE guild_id = ?", (guild_id,))
        for r in (data or {}).get("ranks", []) or []:
            await execute(
                "INSERT INTO ranks (id, name, role_id, min_contracts, sort_order, guild_id) VALUES (?, ?, ?, ?, ?, ?)",
                (_sq_int(r.get("id")), r.get("name"),
                 str(r.get("role_id") or "") if r.get("role_id") else None,
                 _sq_int(r.get("min_contracts")), _sq_int(r.get("sort_order")), guild_id),
            )
        await execute("DELETE FROM rank_requirements_main")
        for r in (req or {}).get("main", []) or []:
            await execute(
                "INSERT INTO rank_requirements_main (rank_from, rank_to, family_contracts, admin_only) VALUES (?, ?, ?, ?)",
                (_sq_int(r.get("rank_from")), _sq_int(r.get("rank_to")),
                 _sq_int(r.get("family_contracts")), _sq_int(r.get("admin_only"))),
            )
        await execute("DELETE FROM rank_requirements_alt")
        for r in (req or {}).get("alt", []) or []:
            await execute(
                "INSERT INTO rank_requirements_alt (rank_from, rank_to, family_contracts, tuning_contracts, require_surname_change, admin_only) VALUES (?, ?, ?, ?, ?, ?)",
                (_sq_int(r.get("rank_from")), _sq_int(r.get("rank_to")),
                 _sq_int(r.get("family_contracts")), _sq_int(r.get("tuning_contracts")),
                 _sq_int(r.get("require_surname_change")), _sq_int(r.get("admin_only"))),
            )
    except Exception as e:
        print(f"[ranks-pull] warn apply: {e}")


async def nudge_site_contracts(bot):
    if bot is None:
        return
    try:
        rows = await fetch_all(
            "SELECT * FROM contracts WHERE confirm_status = 'PENDING' "
            "AND claimed_by IS NOT NULL AND claimed_by != '' AND nudged_at IS NULL "
            "AND site_id IS NOT NULL"
        )
    except Exception as e:
        print(f"[contracts-nudge] warn fetch: {e}")
        return
    from datetime import datetime as _dt, timezone as _tz
    now = _dt.now(_tz.utc)
    for r in rows:
        try:
            ts = _parse_ts(r.get("claimed_at"))
            if not ts or (now - ts).total_seconds() < 600:
                continue
            guild = bot.get_guild(int(r["guild_id"]))
            if guild is None:
                continue
            ch_id = None
            try:
                det = r.get("details")
                if isinstance(det, str):
                    det = json.loads(det)
                ch_id = ((det or {}).get("upload") or {}).get("channel_id")
            except Exception:
                ch_id = None
            if not ch_id:
                cfg = await fetch_all(
                    "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key IN ('contracts_upload_channel_id', 'contracts_log_channel_id')",
                    (str(r["guild_id"]),),
                )
                for row in cfg:
                    if (row["setting_value"] or "").strip().isdigit():
                        ch_id = row["setting_value"].strip()
                        break
            if not ch_id:
                continue
            channel = guild.get_channel(int(ch_id))
            if channel is None:
                try:
                    channel = await guild.fetch_channel(int(ch_id))
                except Exception:
                    continue
            link = f"https://botdiscord-87a.pages.dev/contracts/{r['site_id']}"
            await channel.send(
                f"⏰ <@{r['claimed_by']}> ты взял контракт #{r['site_id']} 10 минут назад, но решения нет.\n{link}")
            await execute("UPDATE contracts SET nudged_at = CURRENT_TIMESTAMP WHERE id = ?",
                          (r["id"],))
        except Exception as e:
            print(f"[contracts-nudge] warn: {e}")


def _parse_ts(s):
    if not s:
        return None
    from datetime import datetime as _dt, timezone as _tz
    t = str(s).strip().replace('Z', '+00:00')
    try:
        dt = _dt.fromisoformat(t)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=_tz.utc)
    return dt


async def poll_site_contracts(bot=None):
    """Забрать контракты с сайта в локальную БД (новые + решения)."""
    if not SYNC_SECRET:
        return
    try:
        guilds = await fetch_all("SELECT guild_id FROM guilds WHERE is_active = 1")
    except Exception as e:
        print(f"[contracts-poll] warn guilds: {e}")
        return
    for g in guilds:
        gid = str(g["guild_id"])
        try:
            await _poll_guild_contracts(bot, gid)
        except Exception as e:
            print(f"[contracts-poll] warn {gid}: {e}")


async def _poll_guild_contracts(bot, guild_id: str):
    cursor = await get_setting("contracts_poll_cursor", guild_id) or "1970-01-01 00:00:00"
    try:
        data = await asyncio.to_thread(
            _api_get,
            f"/guilds/{guild_id}/contracts/?limit=500&since={urllib.parse.quote(cursor)}&include_deleted=1")
    except Exception as e:
        print(f"[contracts-poll] warn api: {e}")
        return
    rows = data if isinstance(data, list) else []
    newest = cursor
    for r in rows:
        try:
            ts = str(r.get("updated_at") or r.get("created_at") or "")
            if ts > newest:
                newest = ts
            await _mirror_site_contract(bot, guild_id, r)
        except Exception as e:
            print(f"[contracts-poll] warn row: {e}")
    if newest != cursor:
        await set_setting("contracts_poll_cursor", newest, guild_id)


def _site_contract_attachments(r: dict) -> list:
    det = r.get("details")
    if isinstance(det, str):
        try:
            det = json.loads(det)
        except Exception:
            det = {}
    raw = (det or {}).get("attachments") or []
    urls = [str(u).strip() for u in raw if str(u).strip()]
    if not urls and r.get("screenshot_url"):
        urls = [str(r["screenshot_url"])]
    return urls


async def _mirror_site_contract(bot, guild_id: str, r: dict):
    site_id = r.get("id")
    if not site_id:
        return
    local = await fetch_one("SELECT * FROM contracts WHERE site_id = ?", (site_id,))

    # Удаление с сайта: убираем зеркало и кнопки в Discord, чтобы контракт
    # больше не участвовал в расчётах и не висел в ревью-канале.
    if r.get("deleted_at"):
        if local:
            try:
                if bot is not None and local.get("discord_message_id"):
                    ch = bot.get_channel(int(local.get("channel_id") or 0))
                    if ch is not None:
                        msg = await ch.fetch_message(int(local["discord_message_id"]))
                        await msg.delete()
            except Exception as e:
                print(f"[contracts-log] delete discord msg warn: {e}")
            # Засчитанные в повышение контракты тоже аннулируем.
            try:
                from cogs.admin_panel import void_promo_credits_by_contract
                await void_promo_credits_by_contract(
                    int(local["id"]), 0,
                    str(r.get("delete_reason") or "Контракт удалён на сайте"))
            except Exception as e:
                print(f"[contracts-poll] void promo credits warn {site_id}: {e}")
            await execute("DELETE FROM contracts WHERE id = ?", (local["id"],))
            print(f"[contracts-poll] deleted site contract {site_id}: {r.get('delete_reason')}")
        return

    want = SITE_TO_LOCAL_STATUS.get(str(r.get("status") or "pending"), "PENDING")
    if not local:
        if str(r.get("status") or "pending") != "pending":
            return  # старые решения без локальной строки не трогаем
        details = r.get("details")
        created = r.get("created_at") or ""
        day_iso = str(created)[:10]
        day_msk = ""
        try:
            y, m, d = day_iso.split("-")
            day_msk = f"{d}-{m}-{y}"
        except Exception:
            pass
        await execute(
            """INSERT INTO contracts
               (guild_id, ts, discord_id, contract_type, price, details, attachment_urls, confirm_status, source_status, site_id, claimed_by, claimed_at, msk_date, msk_date_iso)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 'SITE', ?, ?, ?, ?, ?)""",
            (guild_id, r.get("created_at"), str(r.get("discord_id")),
             str(r.get("contract_type")),
             float(r.get("price") or 0),
             json.dumps(details, ensure_ascii=False) if details else None,
             "\n".join(_site_contract_attachments(r)) or None,
             site_id, r.get("claimed_by"), r.get("claimed_at"), day_msk, day_iso),
        )
        try:
            await execute(
                "INSERT OR IGNORE INTO users (discord_id, guild_id) VALUES (?, ?)",
                (str(r.get("discord_id")), guild_id),
            )
        except Exception:
            pass
        await _post_contract_review(bot, guild_id, r)
        return
    # Подтянуть ссылки на скрины, если зеркало создано до появления этой доработки.
    _atts = _site_contract_attachments(r)
    if _atts and not (local.get("attachment_urls") or "").strip():
        try:
            await execute("UPDATE contracts SET attachment_urls = ? WHERE id = ?",
                          ("\n".join(_atts), local["id"]))
        except Exception as e:
            print(f"[contracts-log] attachments warn: {e}")
    updates = []
    if (local.get("confirm_status") or "PENDING") == "PENDING" and want != "PENDING":
        updates.append(("confirm_status", want))
    if (r.get("claimed_by") or None) != (local.get("claimed_by") or None):
        await execute(
            "UPDATE contracts SET claimed_by = ?, claimed_at = ?, nudged_at = NULL WHERE id = ?",
            (r.get("claimed_by"), r.get("claimed_at"), local["id"]),
        )
        # Взяли с сайта — показать это на зеркале в Discord (иначе кнопка
        # «Взять» сработала, но всем видно только старую карточку).
        try:
            from cogs.admin_panel import ContractActionView, mark_contract_claimed
            await mark_contract_claimed(
                bot, local.get("channel_id"), local.get("discord_message_id"),
                r.get("claimed_by"), view=ContractActionView(int(local["id"])))
        except Exception as e:
            print(f"[contracts-log] claim mark warn: {e}")
    if updates:
        await execute(
            "UPDATE contracts SET confirm_status = ? WHERE id = ?",
            (want, local["id"]),
        )
        await _reply_contract_decision(bot, guild_id, r, want)
        return
    # Старые зеркала без ревью-сообщения: допостить карточку один раз
    if not local.get("discord_message_id") and (local.get("confirm_status") or "PENDING") == "PENDING":
        await _post_contract_review(bot, guild_id, r)


async def _post_contract_review(bot, guild_id: str, r: dict):
    """Кнопки на сообщение отчета (то же сообщение со скринами, дублей нет)."""
    if bot is None:
        return
    try:
        local = await fetch_one("SELECT * FROM contracts WHERE site_id = ?", (r.get("id"),))
        if not local or local.get("discord_message_id"):
            return  # кнопки уже цеплять некуда/нечего
        from cogs.admin_panel import ContractActionView
    except Exception as e:
        print(f"[contracts-log] warn import view: {e}")
        return
    try:
        guild = bot.get_guild(int(guild_id))
        if guild is None:
            return
        details = r.get("details")
        if isinstance(details, str):
            try:
                details = json.loads(details)
            except Exception:
                details = {}
        upload = (details or {}).get("upload") or {}
        ch_id, msg_id = upload.get("channel_id"), upload.get("message_id")
        if not ch_id or not msg_id:
            return
        channel = guild.get_channel(int(ch_id))
        if channel is None:
            try:
                channel = await guild.fetch_channel(int(ch_id))
            except Exception:
                return
        try:
            msg = await channel.fetch_message(int(msg_id))
        except Exception:
            return
        await msg.edit(view=ContractActionView(int(local["id"])))
        await execute(
            "UPDATE contracts SET channel_id = ?, discord_message_id = ? WHERE id = ?",
            (str(channel.id), str(msg.id), local["id"]),
        )
    except Exception as e:
        print(f"[contracts-log] warn: {e}")


async def _reply_contract_decision(bot, guild_id: str, r: dict, decision: str):
    """Решение с сайта - статус на сообщении ревью (без дублей)."""
    if bot is None:
        return
    try:
        local = await fetch_one("SELECT * FROM contracts WHERE site_id = ?", (r.get("id"),))
        if not local or not local.get("discord_message_id"):
            return
        from cogs.admin_panel import mark_contract_message
        await mark_contract_message(
            bot, local.get("channel_id"), local.get("discord_message_id"),
            decision == "APPROVED", f"Контракт #{r.get('id')}",
            decider_id=r.get("decided_by"))
    except Exception as e:
        print(f"[contracts-log] warn: {e}")
