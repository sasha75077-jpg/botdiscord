"""Публикация документации по боту в Discord-каналы.

/documentation_user — документация для игроков (доступна всем).
/documentation_admin — документация для администраторов (только админ-роли).
Обе команды могут получить канал назначения; по умолчанию пишут в текущий.
"""

from __future__ import annotations

from typing import Optional

import discord
from discord import app_commands
from discord.ext import commands

from config import GUILD_ID, GUILD_IDS_LIST
from database import get_setting, set_setting
from cogs.admin_panel import admin_roles_check

GUILD_OBJECTS = [discord.Object(id=g) for g in GUILD_IDS_LIST] or [discord.Object(id=GUILD_ID)]

PAGES_URL = "https://sasha75077-jpg.github.io/botdiscord/#/"
WORKER_URL = "https://melancholia-panel.sasha75077.workers.dev/#/"
MIRROR_URL = "https://botdiscord-87a.pages.dev/#/"

USER_DOCS_CHANNEL_KEY = "docs_user_channel_id"
ADMIN_DOCS_CHANNEL_KEY = "docs_admin_channel_id"

LINKS = (
    f"**Панель (GitHub Pages):** {PAGES_URL}\n"
    f"**Панель (Worker):** {WORKER_URL}\n"
    f"**Зеркало:** {MIRROR_URL}"
)


def _embed(title: str, description: str, color: int) -> discord.Embed:
    e = discord.Embed(title=title, description=description, color=color)
    e.set_footer(text="MajesticBotFam Panel · документация")
    return e


def build_user_docs() -> list[discord.Embed]:
    e1 = _embed(
        "📘 Документация · Игроку (1/2)",
        "Вход, заявки, контракты, КД, премии и повышения.",
        0x38BDF8,
    )
    e1.add_field(
        name="🔐 Вход и доступ",
        value=(
            "Вход через Discord OAuth. Если ты на любом сервере бота — можно подать "
            "family-заявку; при нескольких серверах выбери сервер и канал в форме.\n"
            "Сессия долгоживущая, токен обновляется автоматически."
        ),
        inline=False,
    )
    e1.add_field(
        name="📝 Заявки",
        value=(
            "Скриншоты — только ссылками с Discord CDN. Пользователь видит только свою "
            "заявку и чат. Род FAMQ/первый ранг блокируют повторную подачу. "
            "После approved/rejected чат read-only; удаление заявки админом позволяет подать заново."
        ),
        inline=False,
    )
    e1.add_field(
        name="📄 Контракты",
        value=(
            "`/контракт` — пошаговое меню, товары: Погрузка / Доставка / Погрузка и доставка. "
            "Указывай выплату. Лимиты скриншотов: дары-моря 3, сдача 1, добыча 3, товары 1+1, "
            "ателье 5, агитации 0, WN 10, тюнинг 1, курьер-еды 1."
        ),
        inline=False,
    )
    e1.add_field(
        name="⏱ Личные КД",
        value=(
            "Только тюнинг и курьер-еды. «Сдал личный контракт» сразу создаёт завершённую запись "
            "и КД: тюнинг 2 ч, курьер еды 1 ч 30 мин. Свои откаты правит/сбрасывает только "
            "активировавший. Семейные КД — 24 часа."
        ),
        inline=False,
    )

    e2 = _embed("📘 Документация · Игроку (2/2)", "Премия, ранги и интерфейс.", 0x38BDF8)
    e2.add_field(
        name="💰 Премия",
        value=(
            "Выбирай любые прошедшие недели/даты — кнопки «Следующая» нет. Показывается общая "
            "сумма премии. «Принять» = одобрено. Выплата TXT: Статик;сумма;комментарии. "
            "После rejected можно подать повторно."
        ),
        inline=False,
    )
    e2.add_field(
        name="📈 Ранги и повышения",
        value=(
            "Основная система — только семейные контракты. Альтернативная — семейных поменьше "
            "плюс личные. Засчитываются дары-моря, сдача, товары, ателье, тюнинг, курьер-еды. "
            "Активация, агитации и добыча — не засчитываются. Ранги 8+ назначаются только администратором."
        ),
        inline=False,
    )
    e2.add_field(
        name="🏆 Профиль и таблица",
        value=(
            "В профиле — вкладки выполненных контрактов за всё время по типам и общая сумма "
            "премии. Static для выплат задаётся один раз."
        ),
        inline=False,
    )
    e2.add_field(name="🔗 Ссылки на панели", value=LINKS, inline=False)
    e2.add_field(
        name="❄️ Интерфейс",
        value=(
            "Справа в шапке: выбор сервера, зимний вайб (снежок + огоньки), тема. "
            "Зимний вайб можно выключить. При обновлении сайта — Ctrl+F5."
        ),
        inline=False,
    )
    return [e1, e2]


def build_admin_docs() -> list[discord.Embed]:
    e1 = _embed(
        "📕 Документация · Администратору (1/2)",
        "Контракты, активации, заявки, бонусы и повышения.",
        0xF59E0B,
    )
    e1.add_field(
        name="🔑 Доступ",
        value=(
            "`/admin` или вход на сайт с ролью админа. Роли задаются в «Роли»: panel_admin_role_ids, "
            "bonus_manage_role_ids (owner-only). Рекрутер видит все заявки, но не контракты/бонусы."
        ),
        inline=False,
    )
    e1.add_field(
        name="📄 Контракты",
        value=(
            "Взять (claim) → одобрить/отклонить. Решение принимает только claimer, owner — override. "
            "Роль claim выбирается только в «Роли». Удаление с причиной доступно роли "
            "«Управление премиями и контрактами», пишется в лог."
        ),
        inline=False,
    )
    e1.add_field(
        name="⚡ Активации и КД",
        value=(
            "Исключены из активаций: активация, агитации-wn, агитации-маркетплейс, металлургия-добыча. "
            "КД: семейные 24 ч, тюнинг 2 ч, курьер 1 ч 30 мин. После окончания/сброса запись удаляется, "
            "при сбросе — пинг роли. Автоуведомления выключены по умолчанию и включаются на сайте."
        ),
        inline=False,
    )
    e1.add_field(
        name="📝 Заявки",
        value=(
            "Фильтры: Все / Ожидают / Принятые / Отклоненные. Claimer проверяет, owner override. "
            "При reject — кик. Удаление админом/овнером позволяет повторную подачу."
        ),
        inline=False,
    )
    e1.add_field(
        name="💰 Бонусы",
        value=(
            "Любые прошедшие недели/даты, «Принять» = одобрено, выплата TXT: Статик;сумма;комментарии. "
            "`/bonus_generate`, `/bonus_export`, `/bonus_delete`."
        ),
        inline=False,
    )

    e2 = _embed(
        "📕 Документация · Администратору (2/2)",
        "Повышения, роли, логи и панели.",
        0xF59E0B,
    )
    e2.add_field(
        name="📈 Повышения",
        value=(
            "Отчёты с сайта (site:<uuid>) и из Discord (/promo_submit). "
            "Взять отчёт может админ, approve/reject — только claimer, owner override. "
            "Бот применяет ранг/роли/счётчики и снимает pending_bot_sync. "
            "Отдельный канал логов: promotion_action_log_channel_id. "
            "Переходы 8→9, 9→10, 16→17, 17→18 — admin_only (роль в Discord)."
        ),
        inline=False,
    )
    e2.add_field(
        name="👥 Роли и доступ",
        value=(
            "«Базовый доступ» учитывает FAMQ-роли. Роли первого ранга только блокируют. "
            "Роли claim для заявок/контрактов выбираются в «Роли» и вручную не выдаются. "
            "Переключение гильдии грузит FAMQ и Squella без stale cache."
        ),
        inline=False,
    )
    e2.add_field(
        name="📜 Логи и панели",
        value=(
            "«Журнал действий»: бонусы, контракты, удаление контрактов, повышения; каналы настраиваются "
            "отдельно. Есть вкладки авторизованных/сессий и «В сети». "
            "Команды: /admin_hub, /profile_panel, /post_prices, /refresh_prices."
        ),
        inline=False,
    )
    e2.add_field(name="🔗 Ссылки на панели", value=LINKS, inline=False)
    return [e1, e2]


async def _publish(embeds: list[discord.Embed], channel) -> None:
    for embed in embeds:
        await channel.send(embed=embed)


async def _resolve_channel(interaction: discord.Interaction, explicit, key: str):
    """Явный канал → сохранённый канал → текущий канал."""
    guild = interaction.guild
    if guild is None:
        return None
    if explicit is not None:
        await set_setting(key, str(explicit.id), str(guild.id))
        return explicit
    raw = await get_setting(key, str(guild.id))
    if raw:
        try:
            channel = guild.get_channel(int(raw)) or await guild.fetch_channel(int(raw))
            if channel is not None:
                return channel
        except (ValueError, discord.HTTPException):
            pass
    return interaction.channel


class DocsCog(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(
        name="documentation_user",
        description="Опубликовать документацию для игроков в канале",
    )
    @app_commands.guilds(*GUILD_OBJECTS)
    @app_commands.describe(channel="Канал публикации (по умолчанию — текущий)")
    async def documentation_user(
        self,
        interaction: discord.Interaction,
        channel: Optional[discord.TextChannel] = None,
    ):
        await interaction.response.defer(ephemeral=True)
        target = await _resolve_channel(interaction, channel, USER_DOCS_CHANNEL_KEY)
        if target is None:
            return await interaction.followup.send("❌ Канал не найден.", ephemeral=True)
        try:
            await _publish(build_user_docs(), target)
        except discord.Forbidden:
            return await interaction.followup.send("❌ Нет прав писать в этот канал.", ephemeral=True)
        await interaction.followup.send(f"✅ Документация для игроков опубликована: {target.mention}", ephemeral=True)

    @app_commands.command(
        name="documentation_admin",
        description="Опубликовать документацию для администраторов (только админ)",
    )
    @app_commands.guilds(*GUILD_OBJECTS)
    @app_commands.describe(channel="Канал публикации (по умолчанию — текущий)")
    @admin_roles_check(get_setting)
    async def documentation_admin(
        self,
        interaction: discord.Interaction,
        channel: Optional[discord.TextChannel] = None,
    ):
        await interaction.response.defer(ephemeral=True)
        target = await _resolve_channel(interaction, channel, ADMIN_DOCS_CHANNEL_KEY)
        if target is None:
            return await interaction.followup.send("❌ Канал не найден.", ephemeral=True)
        try:
            await _publish(build_admin_docs(), target)
        except discord.Forbidden:
            return await interaction.followup.send("❌ Нет прав писать в этот канал.", ephemeral=True)
        await interaction.followup.send(
            f"✅ Документация для администраторов опубликована: {target.mention}", ephemeral=True
        )

    @app_commands.command(
        name="set_docs_channels",
        description="Настроить каналы документации (админ)",
    )
    @app_commands.guilds(*GUILD_OBJECTS)
    @app_commands.describe(
        user_channel="Канал документации для игроков",
        admin_channel="Канал документации для администраторов",
    )
    @admin_roles_check(get_setting)
    async def set_docs_channels(
        self,
        interaction: discord.Interaction,
        user_channel: Optional[discord.TextChannel] = None,
        admin_channel: Optional[discord.TextChannel] = None,
    ):
        await interaction.response.defer(ephemeral=True)
        guild = interaction.guild
        if guild is None:
            return await interaction.followup.send("❌ Только на сервере.", ephemeral=True)
        gid = str(guild.id)
        changed = []
        if user_channel is not None:
            await set_setting(USER_DOCS_CHANNEL_KEY, str(user_channel.id), gid)
            changed.append(f"игроки: {user_channel.mention}")
        if admin_channel is not None:
            await set_setting(ADMIN_DOCS_CHANNEL_KEY, str(admin_channel.id), gid)
            changed.append(f"админы: {admin_channel.mention}")
        if not changed:
            return await interaction.followup.send("❌ Укажи хотя бы один канал.", ephemeral=True)
        await interaction.followup.send(
            "✅ Каналы документации: " + "; ".join(changed), ephemeral=True
        )


async def setup(bot: commands.Bot):
    await bot.add_cog(DocsCog(bot))
