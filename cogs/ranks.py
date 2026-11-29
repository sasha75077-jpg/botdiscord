from database import fetch_one, execute, fetch_all, get_setting, set_setting
import discord
import json

SYSTEM_MAIN = "main"
SYSTEM_ALT = "alt"

RANKS_PANEL_CH_KEY = "ranks_panel_channel_id"
RANKS_PANEL_MSG_KEY = "ranks_panel_message_id"


async def build_ranks_embed(guild_id: str) -> discord.Embed:
    ranks = await fetch_all(
        "SELECT id, name, role_id FROM ranks WHERE guild_id = ? ORDER BY sort_order ASC",
        (guild_id,),
    )
    main_reqs = {f"{r['rank_from']}->{r['rank_to']}": r
                 for r in await fetch_all(
                     "SELECT rank_from, rank_to, family_contracts, admin_only "
                     "FROM rank_requirements_main", ())}
    alt_reqs = {f"{r['rank_from']}->{r['rank_to']}": r
                for r in await fetch_all(
                    "SELECT rank_from, rank_to, family_contracts, tuning_contracts, require_surname_change, admin_only "
                    "FROM rank_requirements_alt", ())}

    embed = discord.Embed(
        title="📈 Система повышения", color=0xF1C40F,
        description=(
            "Основная — только семейные: дары моря, металлургия-сдача, товары, ателье.\n"
            "Альтернативная — семейных поменьше + личные (тюнинг, курьер еды).\n"
            "Активация, агитации и добыча не засчитываются."
        ),
    )
    for i, r in enumerate(ranks):
        role_mention = f"<@&{r['role_id']}>" if r.get("role_id") else "—"
        lines = [f"Роль: {role_mention}"]
        if i < len(ranks) - 1:
            nxt = ranks[i + 1]
            key = f"{r['id']}->{nxt['id']}"
            mf = main_reqs.get(key)
            a = alt_reqs.get(key)
            admin_only = bool(int((mf or {}).get("admin_only") or 0)) or \
                bool(int((a or {}).get("admin_only") or 0))
            if admin_only:
                lines.append("Следующий ранг: только администратор (роль в Discord)")
            else:
                lines.append(
                    f"Основная: семейных {(mf or {}).get('family_contracts', '—')} "
                    "(дары, сдача, товары, ателье)"
                )
                if a:
                    lines.append(
                        f"Альт: семейных {a['family_contracts']}, личных {a['tuning_contracts']} "
                        "(тюнинг, курьер)"
                    )
                    if int(a.get("require_surname_change") or 0):
                        lines.append("Альт: нужна смена фамилии")
        embed.add_field(name=f"{i + 1}. {r['name']}", value="\n".join(lines), inline=False)
    if not ranks:
        embed.description = "Лестница рангов пуста — настрой на сайте (Ранги)."
    embed.set_footer(text="Обновляется автоматически")
    return embed


async def ensure_ranks_panel(bot, guild: discord.Guild) -> str:
    gid = str(guild.id)
    ch_id = (await get_setting("promo_panel_channel_id", gid)
             or await get_setting("promo_log_channel_id", gid)
             or await get_setting("promochannelid") or "").strip()
    if not ch_id or not ch_id.isdigit():
        return "no-channel"
    channel = guild.get_channel(int(ch_id))
    if channel is None:
        try:
            channel = await guild.fetch_channel(int(ch_id))
        except Exception:
            return "no-channel"
    msg_id = (await get_setting(RANKS_PANEL_MSG_KEY, gid) or "").strip()
    msg = None
    if msg_id and msg_id.isdigit():
        try:
            msg = await channel.fetch_message(int(msg_id))
        except Exception:
            msg = None
    embed = await build_ranks_embed(gid)
    if msg is None:
        msg = await channel.send(embed=embed)
        try:
            await msg.pin()
        except Exception:
            pass
        await set_setting(RANKS_PANEL_MSG_KEY, str(msg.id), gid)
        return "posted"
    try:
        old = msg.embeds[0].to_dict() if msg.embeds else {}
        if old != embed.to_dict():
            await msg.edit(embed=embed)
    except Exception as e:
        print(f"[ranks-panel] warn edit: {e}")
    try:
        if not msg.pinned:
            await msg.pin()
    except Exception:
        pass
    return "ok"


async def ensure_user(discord_id: str, guild_id: str):
    """Убедиться что пользователь существует в БД для данного сервера"""
    u = await fetch_one(
        "SELECT * FROM users WHERE guild_id = ? AND discord_id = ?",
        (guild_id, discord_id)
    )
    if not u:
        # Найти ранг "Freak" для этого сервера
        freak = await fetch_one(
            "SELECT id FROM ranks WHERE guild_id = ? AND name = 'Freak' LIMIT 1",
            (guild_id,)
        )

        await execute(
            "INSERT INTO users(guild_id, discord_id, current_rank_id, family_total, tuning_total, surname_changed) "
            "VALUES (?, ?, ?, 0, 0, 0)",
            (guild_id, discord_id, freak["id"] if freak else None),
        )
        u = await fetch_one(
            "SELECT * FROM users WHERE guild_id = ? AND discord_id = ?",
            (guild_id, discord_id)
        )
    return u


async def get_next_rank(guild_id: str, current_rank_id: int):
    """Получить следующий ранг для пользователя"""
    return await fetch_one(
        """
        SELECT r2.id AS rank_id, r2.name, r2.role_id, r2.sort_order
        FROM ranks r1
        JOIN ranks r2
          ON r2.guild_id = r1.guild_id AND r2.sort_order > r1.sort_order
        WHERE r1.guild_id = ? AND r1.id = ?
        ORDER BY r2.sort_order ASC
        LIMIT 1
        """,
        (guild_id, current_rank_id),
    )


async def get_main_req(guild_id: str, rank_from: int, rank_to: int):
    """Получить требования основной системы повышения"""
    return await fetch_one(
        "SELECT family_contracts, admin_only FROM rank_requirements_main "
        "WHERE rank_from = ? AND rank_to = ?",
        (rank_from, rank_to),
    )


async def get_alt_req(guild_id: str, rank_from: int, rank_to: int):
    """Получить требования альтернативной системы повышения"""
    return await fetch_one(
        "SELECT family_contracts, tuning_contracts, require_surname_change, admin_only FROM rank_requirements_alt WHERE rank_from = ? AND rank_to = ?",
        (rank_from, rank_to),
    )


def _admin_only_req(value) -> bool:
    """Очень больше числа в требованиях = ранг выдаёт только администратор."""
    try:
        return int(value or 0) > 1_000_000
    except (TypeError, ValueError):
        return False


async def promotion_status(discord_id: str, guild_id: str, system_type: str):
    """Проверить статус возможности повышения"""
    u = await ensure_user(discord_id, guild_id)
    cur_rank = await fetch_one(
        "SELECT * FROM ranks WHERE guild_id = ? AND id = ?",
        (guild_id, u["current_rank_id"])
    )
    nxt = await get_next_rank(guild_id, u["current_rank_id"])

    if not nxt:
        return {"ok": False, "msg": "Ты уже на максимальном ранге.", "data": None}

    fam = int(u["family_total"] or 0)
    tun = int(u["tuning_total"] or 0)
    surname_changed = int(u["surname_changed"] or 0)

    if system_type == SYSTEM_MAIN:
        req = await get_main_req(guild_id, u["current_rank_id"], nxt["rank_id"])
        need_fam = int(req["family_contracts"]) if req else 0
        if int((req or {}).get("admin_only") or 0) or _admin_only_req(need_fam):
            return {
                "ok": False,
                "msg": "Следующий ранг назначается только администратором (роль в Discord).",
                "data": None,
            }
        ok = fam >= need_fam
        return {
            "ok": ok,
            "msg": "",
            "data": {
                "system": SYSTEM_MAIN,
                "from": cur_rank["name"] if cur_rank else "?",
                "to": nxt["name"],
                "family_have": fam,
                "family_need": need_fam,
            },
        }

    if system_type == SYSTEM_ALT:
        req = await get_alt_req(guild_id, u["current_rank_id"], nxt["rank_id"])
        need_fam = int(req["family_contracts"]) if req else 0
        need_tun = int(req["tuning_contracts"]) if req else 0
        need_name = int(req["require_surname_change"]) if req else 0

        if int((req or {}).get("admin_only") or 0) or any(_admin_only_req(v) for v in (need_fam, need_tun)):
            return {
                "ok": False,
                "msg": "Следующий ранг назначается только администратором (роль в Discord).",
                "data": None,
            }

        ok = (fam >= need_fam) and (tun >= need_tun) and ((not need_name) or surname_changed == 1)
        return {
            "ok": ok,
            "msg": "",
            "data": {
                "system": SYSTEM_ALT,
                "from": cur_rank["name"] if cur_rank else "?",
                "to": nxt["name"],
                "family_have": fam,
                "family_need": need_fam,
                "tuning_have": tun,
                "tuning_need": need_tun,
                "surname_required": bool(need_name),
                "surname_changed": bool(surname_changed),
            },
        }

    return {"ok": False, "msg": "Неизвестная система.", "data": None}


async def promo_credit_snapshot(guild_id: str, discord_id: str):
    """Снимок засчитанных контрактов — сайт показывает, за что начислен повышающий."""
    rows = await fetch_all(
        """SELECT pc.id, pc.credit_day, pc.credit_kind, pc.contract_type, pc.contract_id,
                  c.price, c.ts, c.nickname, c.attachment_urls
           FROM promo_credits pc
           LEFT JOIN contracts c ON c.id = pc.contract_id
           WHERE (pc.guild_id = ? OR pc.guild_id IS NULL OR pc.guild_id = '')
             AND pc.discord_id = ? AND COALESCE(pc.voided, 0) = 0
             AND pc.contract_type IN ('дары-моря', 'металлургия-сдача', 'товары', 'ателье', 'тюнинг', 'курьер-еды')
           ORDER BY pc.credit_day DESC, pc.id DESC LIMIT 200""",
        (guild_id, discord_id),
    )
    out = []
    for r in rows or []:
        try:
            shots = json.loads(r.get("attachment_urls") or "[]")
        except Exception:
            shots = []
        out.append({
            "id": r["id"],
            "contract_id": r["contract_id"],
            "day": r["credit_day"],
            "kind": r["credit_kind"],
            "type": r["contract_type"],
            "price": r["price"] or 0,
            "created_at": r["ts"] or r["credit_day"],
            "nickname": r["nickname"] or None,
            "screenshot_url": shots[0] if shots else None,
        })
    return out


async def create_promo_report(discord_id: str, guild_id: str, system_type: str):
    """Создать отчет на повышение"""
    st = await promotion_status(discord_id, guild_id, system_type)
    if not st["data"]:
        return {"ok": False, "reason": st["msg"]}

    existing = await fetch_one(
        "SELECT report_id FROM promotion_reports "
        "WHERE guild_id = ? AND discord_id = ? AND system_type = ? AND status IN ('NEW','TAKEN') "
        "ORDER BY report_id DESC LIMIT 1",
        (guild_id, discord_id, system_type),
    )
    if existing:
        return {"ok": False, "reason": "У тебя уже есть отчёт на рассмотрении."}

    if not st["ok"]:
        return {"ok": False, "reason": "Недостаточно контрактов/условий для подачи."}

    u = await ensure_user(discord_id, guild_id)
    nxt = await get_next_rank(guild_id, u["current_rank_id"])
    if not nxt:
        return {"ok": False, "reason": "Следующий ранг не найден."}

    await execute(
        """
        INSERT INTO promotion_reports(guild_id, discord_id, from_rank_id, to_rank_id, system_type, submitted_at, status)
        VALUES (?, ?, ?, ?, ?, datetime('now'), 'NEW')
        """,
        (guild_id, discord_id, u["current_rank_id"], nxt["rank_id"], system_type),
    )
    rep = await fetch_one(
        "SELECT report_id FROM promotion_reports WHERE guild_id = ? AND discord_id = ? ORDER BY report_id DESC LIMIT 1",
        (guild_id, discord_id),
    )
    try:
        from services.api_sync import queue_promo_sync
        snapshot = await promo_credit_snapshot(str(guild_id), str(discord_id))
        st_data = st.get("data") or {}
        queue_promo_sync(
            str(guild_id), rep["report_id"], str(discord_id),
            from_rank=u["current_rank_id"], to_rank=nxt["rank_id"],
            status="NEW", system_type=system_type,
            have_family=st_data.get("family_have"), need_family=st_data.get("family_need"),
            have_personal=st_data.get("tuning_have"), need_personal=st_data.get("tuning_need"),
            contracts_json=json.dumps(snapshot, ensure_ascii=False),
        )
    except Exception as e:
        print(f"[api_sync] warn: {e}")
    return {"ok": True, "report_id": rep["report_id"]}
