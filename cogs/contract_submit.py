"""Подача контрактов из Discord командой /контракт (когда нет доступа к сайту).

Скрины из slash-команды приходят как ephemeral-ссылки, которые быстро умирают.
Поэтому бот перекладывает их в канал контрактов и использует уже постоянные
CDN-ссылки от своего сообщения-лога.
"""
import asyncio
import io
import json
import traceback
from datetime import datetime, timedelta, timezone

import discord
from discord import app_commands
from discord.ext import commands

from config import GUILD_ID, GUILD_IDS_LIST
from database import execute, fetch_one, get_setting

GUILD_OBJECTS = [discord.Object(id=g) for g in GUILD_IDS_LIST] or [discord.Object(id=GUILD_ID)]

MSK = timezone(timedelta(hours=3))

# Лимиты совпадают с сайтом.
SCREENSHOT_LIMITS = {
    "активация": 1,
    "дары-моря": 3,
    "металлургия-сдача": 1,
    "металлургия-добыча": 3,
    "товары": 2,  # погрузка + доставка
    "ателье": 5,
    "агитации-маркетплейс": 0,
    "агитации-wn": 10,
    "тюнинг": 1,
    "курьер-еды": 1,
}

CONTRACT_CHOICES = [
    app_commands.Choice(name="Активация", value="активация"),
    app_commands.Choice(name="Дары моря", value="дары-моря"),
    app_commands.Choice(name="Металлургия - Сдача", value="металлургия-сдача"),
    app_commands.Choice(name="Металлургия - Добыча", value="металлургия-добыча"),
    app_commands.Choice(name="Товары", value="товары"),
    app_commands.Choice(name="Ателье", value="ателье"),
    app_commands.Choice(name="Агитации - Маркетплейс", value="агитации-маркетплейс"),
    app_commands.Choice(name="Агитации - WN", value="агитации-wn"),
    app_commands.Choice(name="Тюнинг", value="тюнинг"),
    app_commands.Choice(name="Курьер еды (личный)", value="курьер-еды"),
]

AGITATION_TYPES = {"агитации-маркетплейс", "агитации-wn"}

# Доп. поля модалки по типам: (id, label, required, paragraph)
EXTRA_FIELDS: dict[str, list[tuple[str, str, bool, bool]]] = {
    "активация": [("price", "Сумма", True, False)],
    "дары-моря": [("fishType", "Вид рыбы", True, False), ("fishQty", "Количество", True, False)],
    "металлургия-сдача": [("oreType", "Руда (напр. Железная руда)", True, False)],
    "металлургия-добыча": [("iron", "Железо", False, False), ("silver", "Серебро", False, False),
                            ("copper", "Медь", False, False), ("tin", "Олово", False, False),
                            ("gold", "Золото", False, False)],
    "товары": [("delivery", "Доставка (да/нет)", False, False), ("loading", "Погрузка (да/нет)", False, False)],
    "ателье": [("totalUniforms", "Количество формы", True, False)],
    "агитации-маркетплейс": [("links", "Ссылки (каждая с новой строки)", True, True),
                             ("price", "Сумма за контракт", False, False)],
    "агитации-wn": [("wnCategory", "Категория", True, False), ("price", "Сумма за контракт", False, False)],
    "тюнинг": [],
    "курьер-еды": [],
}


def _fields_text(fields: dict) -> str:
    parts: list[str] = []
    for k, v in (fields or {}).items():
        if isinstance(v, list):
            v = ", ".join(str(x) for x in v)
        s = str(v)
        if len(s) > 300:
            s = s[:300] + "…"
        parts.append(f"**{k}**: {s}")
    return "\n".join(parts) or "—"


class ContractModal(discord.ui.Modal):
    def __init__(self, cog: "ContractSubmit", guild_id: int, contract_type: str,
                 attachments: list, price: float | None):
        super().__init__(title=f"Контракт: {contract_type}"[:45])
        self.cog = cog
        self.guild_id = guild_id
        self.contract_type = contract_type
        self.attachments = attachments
        self.base_price = price
        self.inputs: list[tuple[str, discord.ui.TextInput]] = []
        for fid, label, req, para in EXTRA_FIELDS.get(contract_type, []):
            inp = discord.ui.TextInput(
                label=label[:45],
                style=discord.TextStyle.paragraph if para else discord.TextStyle.short,
                required=req, max_length=1000,
            )
            self.add_item(inp)
            self.inputs.append((fid, inp))

    async def on_submit(self, interaction: discord.Interaction):
        fields: dict = {}
        price = self.base_price or 0
        for fid, inp in self.inputs:
            v = (inp.value or "").strip()
            if fid == "price" and v:
                try:
                    price = float(v.replace(" ", "").replace(",", "."))
                except ValueError:
                    return await interaction.response.send_message("❌ Сумма - число.", ephemeral=True)
                fields["price"] = price
            elif fid in ("fishQty", "totalUniforms"):
                try:
                    fields[fid] = int(v) if v else 0
                except ValueError:
                    return await interaction.response.send_message(f"❌ {fid} - число.", ephemeral=True)
            elif fid in ("iron", "silver", "copper", "tin", "gold"):
                try:
                    fields[fid] = int(v) if v else 0
                except ValueError:
                    fields[fid] = 0
            elif fid == "links":
                fields["links"] = [x.strip() for x in v.split("\n") if x.strip()]
            else:
                fields[fid] = v
        ct = self.contract_type
        if ct == "активация" and (not price or price <= 0 or price > 20000):
            return await interaction.response.send_message("❌ Сумма 1..20000.", ephemeral=True)
        if ct == "металлургия-добыча" and not any(fields.get(k, 0) > 0 for k in ("iron", "silver", "copper", "tin", "gold")):
            return await interaction.response.send_message("❌ Укажи хотя бы один ресурс.", ephemeral=True)
        if ct == "товары" and not any(
            str(fields.get(k, "")).lower() in ("да", "yes", "1", "true")
            for k in ("delivery", "loading")
        ):
            return await interaction.response.send_message("❌ Укажи погрузку или доставку (да).", ephemeral=True)

        await interaction.response.defer(ephemeral=True)
        try:
            cid, warn = await self.cog.create_contract(
                self.guild_id, interaction, ct, self.attachments, fields, price)
        except Exception as e:
            traceback.print_exc()
            return await interaction.followup.send(f"❌ Ошибка: {e}", ephemeral=True)
        text = f"✅ Контракт отправлен на проверку (локальный ID {cid})."
        if warn:
            text += f"\n⚠️ {warn}"
        await interaction.followup.send(text, ephemeral=True)


class ContractSubmit(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    async def _log_channel(self, guild: discord.Guild):
        for key in ("contracts_upload_channel_id", "contracts_log_channel_id",
                    "contracts_audit_channel_id", "applications_log_channel_id"):
            try:
                raw = await get_setting(key, str(guild.id))
            except Exception:
                raw = None
            ids = [x.strip() for x in str(raw or "").split(",") if x.strip().isdigit()]
            for cid in ids:
                ch = guild.get_channel(int(cid))
                if ch is None:
                    try:
                        ch = await guild.fetch_channel(int(cid))
                    except Exception:
                        continue
                if ch and hasattr(ch, "send"):
                    return ch
        return None

    @app_commands.command(name="контракт", description="Отправить контракт (тип + скрины)")
    @app_commands.guilds(*GUILD_OBJECTS)
    @app_commands.describe(
        тип="Тип контракта",
        скрин="Скриншот (обязательно, кроме маркетплейса)",
        скрин2="Скриншот 2",
        скрин3="Скриншот 3",
        скрин4="Скриншот 4",
        скрин5="Скриншот 5",
        скрин6="Скриншот 6",
        скрин7="Скриншот 7",
        скрин8="Скриншот 8",
        скрин9="Скриншот 9",
        скрин10="Скриншот 10",
        сумма="Сумма (активация / агитации рекрута)",
    )
    @app_commands.choices(тип=CONTRACT_CHOICES)
    async def contract_cmd(
        self,
        interaction: discord.Interaction,
        тип: app_commands.Choice[str],
        скрин: discord.Attachment | None = None,
        скрин2: discord.Attachment | None = None,
        скрин3: discord.Attachment | None = None,
        скрин4: discord.Attachment | None = None,
        скрин5: discord.Attachment | None = None,
        скрин6: discord.Attachment | None = None,
        скрин7: discord.Attachment | None = None,
        скрин8: discord.Attachment | None = None,
        скрин9: discord.Attachment | None = None,
        скрин10: discord.Attachment | None = None,
        сумма: float | None = None,
    ):
        if not interaction.guild or not isinstance(interaction.user, discord.Member):
            return await interaction.response.send_message("❌ Только на сервере.", ephemeral=True)
        ct = тип.value
        # Роли: рекрут только агитации, юзеру агитации нельзя
        try:
            from cogs.applications import panel_role_of, is_admin as _is_admin
            prole = await panel_role_of(str(interaction.guild.id), str(interaction.user.id))
            is_adm = _is_admin(interaction.user) or prole in ("admin", "owner")
        except Exception:
            prole, is_adm = "user", False
        if ct in AGITATION_TYPES and prole == "user" and not is_adm:
            return await interaction.response.send_message("❌ Агитации только для рекрутов.", ephemeral=True)
        if ct not in AGITATION_TYPES and prole == "recruiter":
            return await interaction.response.send_message("❌ Рекрут отправляет только агитации.", ephemeral=True)

        atts = [a for a in (скрин, скрин2, скрин3, скрин4, скрин5,
                            скрин6, скрин7, скрин8, скрин9, скрин10) if a]
        limit = SCREENSHOT_LIMITS.get(ct, 10)
        if ct == "агитации-маркетплейс":
            if atts:
                return await interaction.response.send_message(
                    "❌ Для маркетплейса скрины не нужны, только ссылки.", ephemeral=True)
        elif not atts:
            return await interaction.response.send_message("❌ Прикрепи скриншот.", ephemeral=True)
        elif len(atts) > limit:
            return await interaction.response.send_message(
                f"❌ Для этого типа максимум {limit} скриншот(ов).", ephemeral=True)

        extras = EXTRA_FIELDS.get(ct, [])
        if not extras:
            await interaction.response.defer(ephemeral=True)
            try:
                cid, warn = await self.create_contract(
                    interaction.guild.id, interaction, ct, atts, {}, сумма or 0)
            except Exception as e:
                traceback.print_exc()
                return await interaction.followup.send(f"❌ Ошибка: {e}", ephemeral=True)
            text = f"✅ Контракт отправлен на проверку (локальный ID {cid})."
            if warn:
                text += f"\n⚠️ {warn}"
            return await interaction.followup.send(text, ephemeral=True)
        await interaction.response.send_modal(
            ContractModal(self, interaction.guild.id, ct, atts, сумма))

    async def create_contract(self, guild_id: int, interaction: discord.Interaction,
                              contract_type: str, attachments: list,
                              fields: dict, price: float | None) -> tuple[int, str]:
        from database import insert_contract_if_new
        from services.api_http import api_post

        now = datetime.now(MSK)
        original_urls = [a.url for a in attachments if getattr(a, "url", None)]
        images = [{"filename": getattr(a, "filename", "image.jpg"),
                   "mime": getattr(a, "content_type", "image/jpeg") or "image/jpeg"} for a in attachments]
        row = {
            "ts": now.strftime("%d.%m.%Y %H:%M:%S"),
            "discord_id": str(interaction.user.id),
            "contract_type": contract_type,
            "channel_id": str(interaction.channel.id) if interaction.channel else "",
            "discord_message_id": str(interaction.id),
            "attachment_urls": "\n".join(original_urls),
            "msk_date": now.strftime("%d-%m-%Y"),
            "msk_date_iso": now.date().isoformat(),
            "details": json.dumps({"fields": fields, "images": images}, ensure_ascii=False),
            "price": float(price or fields.get("price") or 0),
            "fish_type": fields.get("fishType", ""),
            "fish_qty": int(fields.get("fishQty") or 0),
            "ore_type": fields.get("oreType", ""),
            "m_iron": int(fields.get("iron") or 0),
            "m_silver": int(fields.get("silver") or 0),
            "m_copper": int(fields.get("copper") or 0),
            "m_tin": int(fields.get("tin") or 0),
            "m_gold": int(fields.get("gold") or 0),
            "goods_delivery": "YES" if str(fields.get("delivery", "")).lower() in ("да", "yes", "1", "true") else "",
            "goods_loading": "YES" if str(fields.get("loading", "")).lower() in ("да", "yes", "1", "true") else "",
            "atelier_total_uniforms": int(fields.get("totalUniforms") or 0),
            "marketplace_links_count": len(fields.get("links", [])),
            "wn_category": fields.get("wnCategory", ""),
            "wn_screenshots_count": len(attachments) if contract_type == "агитации-wn" else 0,
            "tuning_has_screenshot": "YES" if attachments else "",
            "status": "DISCORD",
        }

        # Сначала локальная строка, чтобы знать ID для кнопок на сообщении-логе.
        # Синк откладываем: он должен уйти уже с постоянными ссылками.
        await insert_contract_if_new({**row, "guild_id": str(guild_id)}, sync=False)
        saved = await fetch_one(
            "SELECT id FROM contracts WHERE guild_id=? AND ts=? AND discord_id=? AND contract_type=?",
            (str(guild_id), row["ts"], row["discord_id"], contract_type),
        )
        cid = int(saved["id"]) if saved else 0
        warn = ""

        if attachments:
            try:
                ch = await self._log_channel(interaction.guild)
                if ch is None:
                    raise RuntimeError("канал контрактов не настроен")
                files = []
                for a in attachments:
                    data = await a.read()
                    files.append(discord.File(io.BytesIO(data), filename=a.filename or "image.jpg"))

                static = await fetch_one(
                    "SELECT static FROM users WHERE discord_id=? AND guild_id=?",
                    (row["discord_id"], str(guild_id)),
                )
                pings = ""
                try:
                    raw_pings = await get_setting("contracts_ping_role_ids", str(guild_id)) or ""
                    pings = " ".join(
                        f"<@&{x.strip()}>" for x in str(raw_pings).split(",")
                        if x.strip().isdigit()
                    )
                except Exception:
                    pass

                embed = discord.Embed(title="Отчет по контракту", color=0x2E86DE,
                                      timestamp=datetime.now(timezone.utc))
                embed.add_field(name="Контракт", value=contract_type, inline=False)
                embed.add_field(name="Цена", value=str(row["price"]), inline=False)
                embed.add_field(name="Статик #", value=str((static or {}).get("static") or "—"), inline=False)
                if fields:
                    txt = _fields_text(fields)
                    embed.add_field(name="Детали", value=txt[:1024] or "—", inline=False)
                embed.add_field(name="TAG", value=f"<@{row['discord_id']}>", inline=True)
                embed.add_field(name="ID", value=row["discord_id"], inline=True)
                embed.set_footer(text=f"Локальный ID {cid}")

                msg = await ch.send(content=pings or None, embed=embed, files=files)
                perm = [a.url for a in msg.attachments if getattr(a, "url", None)]
                if perm:
                    det = json.loads(row["details"] or "{}")
                    det["attachments"] = perm
                    det["images"] = images
                    det["upload"] = {"channel_id": str(ch.id), "message_id": str(msg.id)}
                    row["attachment_urls"] = "\n".join(perm)
                    row["details"] = json.dumps(det, ensure_ascii=False)
                    await execute(
                        "UPDATE contracts SET channel_id=?, discord_message_id=?, attachment_urls=?, details=? WHERE id=?",
                        (str(ch.id), str(msg.id), row["attachment_urls"], row["details"], cid),
                    )
                try:
                    from cogs.admin_panel import ContractActionView
                    await msg.edit(view=ContractActionView(cid))
                except Exception as e:
                    print(f"[contract-submit] buttons warn: {e}")
            except Exception as e:
                warn = f"отчет в лог не попал: {e}"
                print(f"[contract-submit] log error:\n{traceback.format_exc()}")

        try:
            usr = await fetch_one(
                "SELECT static FROM users WHERE discord_id=? AND guild_id=?",
                (row["discord_id"], str(guild_id)),
            )
            payload = {
                "ts": row["ts"],
                "discord_id": row["discord_id"],
                "contract_type": contract_type,
                "price": row["price"],
                "status": "PENDING",
                "static": (usr or {}).get("static"),
                "attachments": row["attachment_urls"] or None,
            }
            # Синк делаем дожидаемо, чтобы успеть проставить site_id и не
            # получить дубль при следующем опросе сайта ботом.
            res = await asyncio.to_thread(
                api_post, f"/guilds/{guild_id}/contracts/sync", payload)
            if isinstance(res, dict) and res.get("id") and cid:
                await execute("UPDATE contracts SET site_id=? WHERE id=?",
                              (str(res["id"]), cid))
        except Exception as e:
            print(f"[contract-submit] sync warn: {e}")
        return cid, warn


async def setup(bot):
    await bot.add_cog(ContractSubmit(bot))
