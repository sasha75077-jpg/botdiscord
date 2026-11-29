"""Мастер отправки контракта из Discord.

/контракт -> выбираем тип в меню, заполняем модальное окно, затем в личке
скидываем скриншоты и жмём «Готово». Бот перекладывает скрины в канал
контрактов (постоянные CDN-ссылки) и публикует отчёт с кнопками ревью.
"""
import asyncio
import io
import json
import time
import traceback
from datetime import datetime, timedelta, timezone

import discord
from discord import app_commands
from discord.ext import commands

from config import GUILD_ID, GUILD_IDS_LIST
from database import execute, fetch_one, get_setting

GUILD_OBJECTS = [discord.Object(id=g) for g in GUILD_IDS_LIST] or [discord.Object(id=GUILD_ID)]

MSK = timezone(timedelta(hours=3))
SESSION_TTL = 10 * 60  # 10 минут на загрузку скринов в личке
YES_VALUES = {"YES", "TRUE", "1", "ДА", "Да", "да"}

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

TYPE_LABELS = {
    "активация": "Активация",
    "дары-моря": "Дары моря",
    "металлургия-сдача": "Металлургия — сдача",
    "металлургия-добыча": "Металлургия — добыча",
    "товары": "Товары",
    "ателье": "Ателье",
    "агитации-маркетплейс": "Агитации — маркетплейс",
    "агитации-wn": "Агитации — WN",
    "тюнинг": "Тюнинг",
    "курьер-еды": "Курьер еды",
}

ORE_KEYS = {
    "Железная руда": "ore.delivery.iron",
    "Серебряная руда": "ore.delivery.silver",
    "Медная руда": "ore.delivery.copper",
    "Оловянная руда": "ore.delivery.tin",
    "Золотая руда": "ore.delivery.gold",
}
ORE_UNITS = {
    "iron": "ore_unit:iron", "silver": "ore_unit:silver", "copper": "ore_unit:copper",
    "tin": "ore_unit:tin", "gold": "ore_unit:gold",
}

CONTRACT_CHOICES = [
    app_commands.Choice(name=TYPE_LABELS[k], value=k) for k in TYPE_LABELS
]
AGITATION_TYPES = {"агитации-маркетплейс", "агитации-wn"}

GOODS_MODES = {
    "loading": ("Погрузка", {"loading": "YES", "delivery": ""}, 1),
    "delivery": ("Доставка", {"loading": "", "delivery": "YES"}, 1),
    "both": ("Погрузка и доставка", {"loading": "YES", "delivery": "YES"}, 2),
}

FIELD_LABELS = {
    "price": "Сумма",
    "fishType": "Вид рыбы",
    "fishQty": "Количество",
    "oreType": "Руда",
    "iron": "Железо",
    "silver": "Серебро",
    "copper": "Медь",
    "tin": "Олово",
    "gold": "Золото",
    "loading": "Погрузка",
    "delivery": "Доставка",
    "totalUniforms": "Форма",
    "links": "Ссылки",
    "wnCategory": "Категория",
    "wn_screenshots_count": "Скриншотов",
}

# Поля модалки: (id, label, required, paragraph, placeholder)
EXTRA_FIELDS: dict[str, list[tuple[str, str, bool, bool, str]]] = {
    "активация": [("price", "Сумма", True, False, "Целое число")],
    "дары-моря": [("fishType", "Вид рыбы", True, False, "Например: золотая рыбка"),
                  ("fishQty", "Количество", True, False, "Число")],
    "металлургия-сдача": [("oreType", "Руда", True, False, "Железная руда / Серебряная руда / ...")],
    "металлургия-добыча": [("iron", "Железо", False, False, "0"), ("silver", "Серебро", False, False, "0"),
                           ("copper", "Медь", False, False, "0"), ("tin", "Олово", False, False, "0"),
                           ("gold", "Золото", False, False, "0")],
    # Товары выбираются отдельным меню: погрузка / доставка / оба варианта.
    "товары": [],
    "ателье": [("totalUniforms", "Количество формы", True, False, "Число")],
    "агитации-маркетплейс": [("links", "Ссылки (каждая с новой строки)", True, True, "https://...")],
    "агитации-wn": [("wnCategory", "Категория", True, False, "Зеленка(чат) или Уведомление")],
    "тюнинг": [],
    "курьер-еды": [],
}


def _yes(v: any) -> bool:
    return str(v or "").strip() in YES_VALUES


def _fields_text(fields: dict) -> str:
    parts: list[str] = []
    for k, v in (fields or {}).items():
        if k == "payout" or k == "images" or k == "attachments" or k == "upload":
            continue
        if k in ("loading", "delivery"):
            s = "Да" if _yes(v) else "Нет"
        elif k == "wnCategory":
            s = _norm_wn_category(str(v))
        elif isinstance(v, list):
            s = ", ".join(str(x) for x in v)
        else:
            s = str(v)
        if len(s) > 300:
            s = s[:300] + "…"
        parts.append(f"**{FIELD_LABELS.get(k, k)}**: {s}")
    return "\n".join(parts) or "—"


def _norm_wn_category(v: str) -> str:
    s = (v or "").strip().lower()
    if "зелен" in s:
        return "Зеленка(чат)"
    if "уведомл" in s or "обзвон" in s:
        return "Уведомление"
    return (v or "").strip()


def _money(v) -> str:
    n = float(v or 0)
    return str(int(n)) if n == int(n) else f"{n:g}"


def has_active_session(bot, user_id: int) -> bool:
    """Чтобы скрины для контракта не ушли в чат заявки."""
    cog = bot.get_cog("ContractSubmit")
    return bool(cog and user_id in (cog.sessions or {}))


async def calc_base_price(contract_type: str, fields: dict, attachments_count: int) -> float:
    """Базовая выплата по ценам панели (без надбавки ранга)."""
    from services.prices import get_price

    if contract_type == "активация":
        return float(fields.get("price") or 0)
    if contract_type == "ателье":
        return int(fields.get("totalUniforms") or 0) * await get_price("atelier.uniform")
    if contract_type == "металлургия-сдача":
        return await get_price(ORE_KEYS.get(str(fields.get("oreType") or "").strip(), ""))
    if contract_type == "металлургия-добыча":
        total = 0.0
        for k, key in ORE_UNITS.items():
            total += int(fields.get(k) or 0) * await get_price(key)
        return total
    if contract_type == "товары":
        total = 0.0
        if _yes(fields.get("delivery")):
            total += await get_price("goods.delivery")
        if _yes(fields.get("loading")):
            total += await get_price("goods.loading")
        return total
    if contract_type == "агитации-маркетплейс":
        return len(fields.get("links") or []) * await get_price("agit:marketplace_link")
    if contract_type == "агитации-wn":
        cat = _norm_wn_category(fields.get("wnCategory"))
        key = "agit:wn_green" if cat == "Зеленка(чат)" else (
            "agit:wn_notice" if cat == "Уведомление" else "")
        return attachments_count * await get_price(key) if key else 0.0
    if contract_type == "тюнинг":
        return await get_price("tuning:with_screenshot")
    if contract_type == "курьер-еды":
        return await get_price("courier:delivery")
    return 0.0


def payout_details(contract_type: str, fields: dict, attachments_count: int) -> dict:
    """Поля, по которым воркер считает выплату (совпадает с v_contract_value)."""
    d: dict = {}
    if contract_type == "ателье":
        d["totalUniforms"] = int(fields.get("totalUniforms") or 0)
    elif contract_type == "металлургия-сдача":
        d["oreType"] = str(fields.get("oreType") or "").strip()
    elif contract_type == "металлургия-добыча":
        for k in ORE_UNITS:
            d[k] = int(fields.get(k) or 0)
    elif contract_type == "товары":
        d["loading"] = "YES" if _yes(fields.get("loading")) else ""
        d["delivery"] = "YES" if _yes(fields.get("delivery")) else ""
    elif contract_type == "агитации-маркетплейс":
        d["links"] = list(fields.get("links") or [])
    elif contract_type == "агитации-wn":
        d["wnCategory"] = _norm_wn_category(fields.get("wnCategory"))
        d["wn_screenshots_count"] = attachments_count
    return d


class ContractTypeSelect(discord.ui.Select):
    def __init__(self, cog: "ContractSubmit", allowed_types: list[str]):
        self.cog = cog
        options = []
        for k in allowed_types:
            desc = ("1 или 2 скриншота" if k == "товары"
                    else f"до {SCREENSHOT_LIMITS[k]} скриншот(ов)")
            options.append(discord.SelectOption(label=TYPE_LABELS[k], value=k, description=desc))
        super().__init__(placeholder="Выбери тип контракта…", options=options,
                         min_values=1, max_values=1, custom_id="contract_type_select")

    async def callback(self, interaction: discord.Interaction):
        ct = self.values[0]
        if ct == "товары":
            embed = discord.Embed(
                title="Товары: что делал?",
                description=(
                    "Выбери один вариант — нужен 1 скриншот.\n"
                    "Если и грузил, и доставлял — выбери «Погрузка и доставка», тогда нужно 2 скриншота."
                ),
                color=0x9B59B6,
            )
            return await interaction.response.edit_message(
                embed=embed, view=GoodsModeView(self.cog, interaction.user.id))
        fields_defs = EXTRA_FIELDS.get(ct, [])
        if fields_defs:
            await interaction.response.send_modal(
                ContractModal(self.cog, interaction, ct))
            return
        await interaction.response.defer(ephemeral=True)
        await self.cog.start_screenshots(interaction, ct, {}, {})


class GoodsModeSelect(discord.ui.Select):
    def __init__(self, cog: "ContractSubmit"):
        self.cog = cog
        options = [
            discord.SelectOption(label=label, value=key,
                                 description=f"{limit} скриншот(а)")
            for key, (label, _fields, limit) in GOODS_MODES.items()
        ]
        super().__init__(placeholder="Погрузка / доставка / оба…", options=options,
                         min_values=1, max_values=1, custom_id="contract_goods_mode")

    async def callback(self, interaction: discord.Interaction):
        mode = self.values[0]
        _label, fields, limit = GOODS_MODES[mode]
        await interaction.response.defer(ephemeral=True)
        await self.cog.start_screenshots(
            interaction, "товары", dict(fields), {}, limit_override=limit)


class GoodsModeView(discord.ui.View):
    def __init__(self, cog: "ContractSubmit", user_id: int):
        super().__init__(timeout=SESSION_TTL)
        self.cog = cog
        self.user_id = user_id
        self.add_item(GoodsModeSelect(cog))

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        return interaction.user.id == self.user_id

    @discord.ui.button(label="Отмена", style=discord.ButtonStyle.gray, custom_id="contract_goods_cancel")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="Отменено.", embed=None, view=None)


class ContractSetupView(discord.ui.View):
    def __init__(self, cog: "ContractSubmit", user_id: int, allowed_types: list[str]):
        super().__init__(timeout=SESSION_TTL)
        self.cog = cog
        self.user_id = user_id
        self.add_item(ContractTypeSelect(cog, allowed_types))

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        return interaction.user.id == self.user_id

    @discord.ui.button(label="Отмена", style=discord.ButtonStyle.gray, custom_id="contract_setup_cancel")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await interaction.response.edit_message(content="Отменено.", embed=None, view=None)

    async def on_timeout(self):
        for item in self.children:
            if isinstance(item, discord.ui.Select):
                item.disabled = True


class ScreenshotDoneView(discord.ui.View):
    def __init__(self, cog: "ContractSubmit", user_id: int, dm_message_id: int | None = None):
        super().__init__(timeout=SESSION_TTL)
        self.cog = cog
        self.user_id = user_id
        self.dm_message_id = dm_message_id

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        return interaction.user.id == self.user_id

    @discord.ui.button(label="✅ Готово, отправить", style=discord.ButtonStyle.success,
                       custom_id="contract_screens_done")
    async def done(self, interaction: discord.Interaction, button: discord.ui.Button):
        await self.cog.finish_session(interaction, send=True, dm_message_id=self.dm_message_id)

    @discord.ui.button(label="Отмена", style=discord.ButtonStyle.danger,
                       custom_id="contract_screens_cancel")
    async def cancel(self, interaction: discord.Interaction, button: discord.ui.Button):
        await self.cog.finish_session(interaction, send=False, dm_message_id=self.dm_message_id)

    async def on_timeout(self):
        session = self.cog.sessions.get(self.user_id)
        if session and session.get("dm_message_id") == self.dm_message_id:
            self.cog.sessions.pop(self.user_id, None)


class ContractModal(discord.ui.Modal):
    def __init__(self, cog: "ContractSubmit", interaction: discord.Interaction, contract_type: str):
        super().__init__(title=f"Контракт: {TYPE_LABELS[contract_type]}"[:45])
        self.cog = cog
        self.interaction = interaction
        self.contract_type = contract_type
        self.inputs: list[tuple[str, discord.ui.TextInput]] = []
        for fid, label, req, para, placeholder in EXTRA_FIELDS.get(contract_type, []):
            inp = discord.ui.TextInput(
                label=label[:45],
                style=discord.TextStyle.paragraph if para else discord.TextStyle.short,
                required=req, max_length=1000, placeholder=placeholder[:100],
            )
            self.add_item(inp)
            self.inputs.append((fid, inp))

    async def on_submit(self, interaction: discord.Interaction):
        fields: dict = {}
        for fid, inp in self.inputs:
            v = (inp.value or "").strip()
            if fid == "price":
                try:
                    fields[fid] = float(v.replace(" ", "").replace(",", "."))
                except ValueError:
                    return await interaction.response.send_message("❌ Сумма — число.", ephemeral=True)
            elif fid in ("fishQty", "totalUniforms", "iron", "silver", "copper", "tin", "gold"):
                try:
                    fields[fid] = int(v) if v else 0
                except ValueError:
                    if fid in ("iron", "silver", "copper", "tin", "gold"):
                        fields[fid] = 0
                    else:
                        return await interaction.response.send_message(f"❌ {fid} — число.", ephemeral=True)
            elif fid == "links":
                fields[fid] = [x.strip() for x in v.split("\n") if x.strip()]
            else:
                fields[fid] = v

        ct = self.contract_type
        if ct == "активация" and (not fields.get("price") or fields["price"] <= 0 or fields["price"] > 20000):
            return await interaction.response.send_message("❌ Сумма 1..20000.", ephemeral=True)
        if ct == "дары-моря" and (not fields.get("fishType") or int(fields.get("fishQty") or 0) <= 0):
            return await interaction.response.send_message("❌ Укажи вид рыбы и количество.", ephemeral=True)
        if ct == "ателье" and int(fields.get("totalUniforms") or 0) <= 0:
            return await interaction.response.send_message("❌ Укажи количество формы.", ephemeral=True)
        if ct == "металлургия-сдача" and fields.get("oreType") not in ORE_KEYS:
            return await interaction.response.send_message(
                "❌ Напиши руду точно: Железная руда / Серебряная руда / Медная руда / Оловянная руда / Золотая руда.",
                ephemeral=True)
        if ct == "металлургия-добыча" and not any(int(fields.get(k) or 0) > 0 for k in ORE_UNITS):
            return await interaction.response.send_message("❌ Укажи хотя бы один ресурс.", ephemeral=True)
        if ct == "агитации-маркетплейс" and not fields.get("links"):
            return await interaction.response.send_message("❌ Вставь хотя бы одну ссылку.", ephemeral=True)
        if ct == "агитации-wn":
            fields["wnCategory"] = _norm_wn_category(fields.get("wnCategory"))
            if fields["wnCategory"] not in ("Зеленка(чат)", "Уведомление"):
                return await interaction.response.send_message(
                    "❌ Категория: Зеленка(чат) или Уведомление.", ephemeral=True)

        await interaction.response.defer(ephemeral=True)
        await self.cog.start_screenshots(interaction, ct, fields, {})


class ContractSubmit(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.sessions: dict[int, dict] = {}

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

    @app_commands.command(name="контракт", description="Отправить контракт (пошагово, с модальным окном)")
    @app_commands.guilds(*GUILD_OBJECTS)
    async def contract_cmd(self, interaction: discord.Interaction):
        if not interaction.guild or not isinstance(interaction.user, discord.Member):
            return await interaction.response.send_message("❌ Только на сервере.", ephemeral=True)

        # Цены могли поменять на сайте буквально сейчас — подтягиваем перед подачей.
        try:
            from services.prices_sync import pull_prices
            await pull_prices()
        except Exception as e:
            print(f"[contract-submit] price refresh warn: {e}")

        try:
            from cogs.applications import panel_role_of, is_admin as _is_admin
            prole = await panel_role_of(str(interaction.guild.id), str(interaction.user.id))
            is_adm = _is_admin(interaction.user) or prole in ("admin", "owner")
        except Exception:
            prole, is_adm = "user", False

        allowed_types = list(TYPE_LABELS)
        if not is_adm:
            if prole == "recruiter":
                allowed_types = [k for k in TYPE_LABELS if k in AGITATION_TYPES]
            elif prole == "user":
                allowed_types = [k for k in TYPE_LABELS if k not in AGITATION_TYPES]

        embed = discord.Embed(
            title="📝 Мастер контракта",
            description=(
                "1. Выбери тип контракта (для товаров — что грузил/доставлял).\n"
                "2. Заполни поля в модальном окне — выплата посчитается по ценам панели.\n"
                "3. В личке боту пришли скриншоты и нажми «Готово». Нет скринов — не надо.\n\n"
                "Если личка закрыта — открой её в настройках сервера."
            ),
            color=0x9B59B6,
        )
        await interaction.response.send_message(
            embed=embed,
            view=ContractSetupView(self, interaction.user.id, allowed_types),
            ephemeral=True)

    async def start_screenshots(self, interaction: discord.Interaction, contract_type: str,
                                fields: dict, extra: dict, limit_override: int | None = None):
        guild = interaction.guild
        if guild is None:
            return await interaction.followup.send("❌ Только на сервере.", ephemeral=True)
        limit = limit_override if limit_override is not None else SCREENSHOT_LIMITS.get(contract_type, 10)
        count = 0 if limit == 0 else int(extra.get("attachments_count") or 0)
        price = await calc_base_price(contract_type, fields, count)

        channel_id = str(interaction.channel.id) if interaction.channel else ""
        if limit == 0:
            cid, warn = await self.create_contract(
                guild.id, guild, interaction.user.id, contract_type, [], fields, price,
                channel_id=channel_id)
            text = (f"✅ Контракт отправлен на проверку (локальный ID {cid}).\n"
                    f"💰 Выплата по ценам панели: **{_money(price)}**")
            if warn:
                text += f"\n⚠️ {warn}"
            return await interaction.followup.send(text, ephemeral=True)

        session = {
            "guild_id": guild.id,
            "contract_type": contract_type,
            "fields": fields,
            "price": price,
            "attachments": [],
            "limit": limit,
            "channel_id": channel_id,
            "created": time.time(),
        }
        try:
            dm = await interaction.user.create_dm()
            view = ScreenshotDoneView(self, interaction.user.id)
            price_hint = f"\n\n💰 Ориентировочная выплата: **{_money(price)}**"
            if contract_type == "агитации-wn":
                price_hint += " за скриншот"
            msg = await dm.send(embed=discord.Embed(
                title=f"Скриншоты: {TYPE_LABELS[contract_type]}",
                description=(
                    f"Пришли сюда до **{limit}** скриншотов (можно несколько сообщений),\n"
                    "потом нажми «Готово, отправить». 10 минут на отправку."
                    + price_hint
                ),
                color=0x3498DB,
            ), view=view)
            view.dm_message_id = msg.id
            session["dm_message_id"] = msg.id
        except Exception as e:
            return await interaction.followup.send(
                f"❌ Не могу написать тебе в личку ({e}). Разреши DM от сервера и попробуй снова.",
                ephemeral=True)
        self.sessions[interaction.user.id] = session
        await interaction.followup.send(
            f"✅ Продолжай в личке с ботом: пришли до {limit} скриншотов и нажми «Готово».",
            ephemeral=True)

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message):
        if message.guild is not None or message.author.bot:
            return
        session = self.sessions.get(message.author.id)
        if not session or time.time() - session["created"] > SESSION_TTL:
            return
        if not message.attachments:
            return
        room = session["limit"] - len(session["attachments"])
        if room <= 0:
            return
        added = 0
        for a in message.attachments:
            if not (a.content_type or "").startswith("image/"):
                continue
            if a.size > 8 * 1024 * 1024:
                await message.reply("❌ Файл больше 8 МБ, пропускаю.")
                continue
            if added >= room:
                break
            session["attachments"].append(a)
            added += 1
        if added:
            await message.reply(
                f"✅ Добавлено скриншотов: {len(session['attachments'])}/{session['limit']}.\n"
                "Теперь нажми «✅ Готово, отправить» в сообщении выше.")

    async def finish_session(self, interaction: discord.Interaction, send: bool,
                             dm_message_id: int | None = None):
        session = self.sessions.get(interaction.user.id)
        if session and dm_message_id is not None and session.get("dm_message_id") != dm_message_id:
            return await interaction.response.send_message(
                "❌ Эта отправка уже закрыта. Запусти `/контракт` заново.", ephemeral=True)
        if not session or time.time() - session["created"] > SESSION_TTL:
            self.sessions.pop(interaction.user.id, None)
            try:
                await interaction.response.edit_message(
                    content="⏰ Время вышло. Запусти `/контракт` заново.", embed=None, view=None)
            except Exception:
                pass
            return
        if not send:
            self.sessions.pop(interaction.user.id, None)
            return await interaction.response.edit_message(
                content="Отменено.", embed=None, view=None)
        if session["limit"] > 0 and not session["attachments"]:
            # Сессию НЕ удаляем: пользователь может прислать скриншот позже
            # и нажать «Готово» ещё раз.
            return await interaction.response.send_message(
                "❌ Сначала пришли сюда хотя бы один скриншот, потом снова нажми «✅ Готово, отправить».",
                ephemeral=True)

        self.sessions.pop(interaction.user.id, None)
        await interaction.response.defer()
        guild = self.bot.get_guild(session["guild_id"])
        if guild is None:
            try:
                guild = await self.bot.fetch_guild(session["guild_id"])
            except Exception:
                guild = None
        if guild is None:
            return await interaction.followup.edit_message(
                message_id=session.get("dm_message_id"), content="❌ Сервер недоступен.", embed=None, view=None)
        try:
            # WN оплачивается за каждый скрин, поэтому пересчитываем после загрузки.
            final_price = await calc_base_price(
                session["contract_type"], session["fields"], len(session["attachments"]))
            cid, warn = await self.create_contract(
                session["guild_id"], guild, interaction.user.id, session["contract_type"],
                session["attachments"], session["fields"], final_price,
                channel_id=session.get("channel_id", ""))
            text = (f"✅ Контракт отправлен на проверку (локальный ID {cid}).\n"
                    f"💰 Выплата по ценам панели: **{_money(final_price)}**")
            if warn:
                text += f"\n⚠️ {warn}"
        except Exception as e:
            traceback.print_exc()
            text = f"❌ Ошибка: {e}"
        await interaction.followup.edit_message(
            message_id=session.get("dm_message_id"), content=text, embed=None, view=None)

    async def create_contract(self, guild_id: int, guild: discord.Guild, user_id: int,
                              contract_type: str, attachments: list,
                              fields: dict, price: float | None, channel_id: str = "") -> tuple[int, str]:
        from database import insert_contract_if_new
        from services.api_http import api_post

        now = datetime.now(MSK)
        discord_id = str(user_id)
        original_urls = [a.url for a in attachments if getattr(a, "url", None)]
        images = [{"filename": getattr(a, "filename", "image.jpg"),
                   "mime": getattr(a, "content_type", "image/jpeg") or "image/jpeg"} for a in attachments]
        pay_det = payout_details(contract_type, fields, len(attachments))
        base_price = await calc_base_price(contract_type, fields, len(attachments)) if price is None else float(price)
        details = {"fields": fields, "payout": pay_det, "images": images, **pay_det}
        row = {
            "ts": now.strftime("%d.%m.%Y %H:%M:%S"),
            "discord_id": discord_id,
            "contract_type": contract_type,
            "channel_id": channel_id,
            "discord_message_id": "",
            "attachment_urls": "\n".join(original_urls),
            "msk_date": now.strftime("%d-%m-%Y"),
            "msk_date_iso": now.date().isoformat(),
            "details": json.dumps(details, ensure_ascii=False),
            "price": base_price,
            "fish_type": fields.get("fishType", ""),
            "fish_qty": int(fields.get("fishQty") or 0),
            "ore_type": str(fields.get("oreType") or "").strip(),
            "m_iron": int(fields.get("iron") or 0),
            "m_silver": int(fields.get("silver") or 0),
            "m_copper": int(fields.get("copper") or 0),
            "m_tin": int(fields.get("tin") or 0),
            "m_gold": int(fields.get("gold") or 0),
            "goods_delivery": "YES" if _yes(fields.get("delivery")) else "",
            "goods_loading": "YES" if _yes(fields.get("loading")) else "",
            "atelier_total_uniforms": int(fields.get("totalUniforms") or 0),
            "marketplace_links_count": len(fields.get("links") or []),
            "wn_category": _norm_wn_category(fields.get("wnCategory")),
            "wn_screenshots_count": len(attachments) if contract_type == "агитации-wn" else 0,
            "tuning_has_screenshot": "YES" if attachments else "",
            "status": "DISCORD",
        }

        # Сначала локальная строка, чтобы знать ID для кнопок на сообщении-логе.
        await insert_contract_if_new({**row, "guild_id": str(guild_id)}, sync=False)
        saved = await fetch_one(
            "SELECT id FROM contracts WHERE guild_id=? AND ts=? AND discord_id=? AND contract_type=?",
            (str(guild_id), row["ts"], discord_id, contract_type),
        )
        cid = int(saved["id"]) if saved else 0
        warn = ""

        if attachments:
            try:
                ch = await self._log_channel(guild)
                if ch is None:
                    raise RuntimeError("канал контрактов не настроен")
                files = []
                for a in attachments:
                    data = await a.read()
                    files.append(discord.File(io.BytesIO(data), filename=a.filename or "image.jpg"))

                static = await fetch_one(
                    "SELECT static FROM users WHERE discord_id=? AND guild_id=?",
                    (discord_id, str(guild_id)),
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
                embed.add_field(name="Контракт", value=TYPE_LABELS.get(contract_type, contract_type), inline=True)
                embed.add_field(name="Выплата", value=_money(base_price), inline=True)
                embed.add_field(name="Статик #", value=str((static or {}).get("static") or "—"), inline=True)

                details_for_embed = dict(fields)
                for k, v in payout_details(contract_type, fields, len(attachments)).items():
                    details_for_embed.setdefault(k, v)
                if details_for_embed:
                    embed.add_field(name="Детали", value=_fields_text(details_for_embed)[:1024] or "—", inline=False)

                embed.add_field(name="TAG", value=f"<@{discord_id}>", inline=True)
                embed.add_field(name="ID", value=discord_id, inline=True)
                embed.set_footer(text=f"Локальный ID {cid}")

                msg = await ch.send(content=pings or None, embed=embed, files=files)
                perm = [a.url for a in msg.attachments if getattr(a, "url", None)]
                if perm:
                    details["attachments"] = perm
                    details["upload"] = {"channel_id": str(ch.id), "message_id": str(msg.id)}
                    row["attachment_urls"] = "\n".join(perm)
                    row["details"] = json.dumps(details, ensure_ascii=False)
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

        # Синк дожидается ответа, чтобы проставить site_id и не получить дубль.
        try:
            usr = await fetch_one(
                "SELECT static FROM users WHERE discord_id=? AND guild_id=?",
                (discord_id, str(guild_id)),
            )
            payload = {
                "ts": row["ts"],
                "discord_id": discord_id,
                "contract_type": contract_type,
                "price": base_price,
                "status": "PENDING",
                "static": (usr or {}).get("static"),
                "attachments": row["attachment_urls"] or None,
                "details": details,
            }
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
