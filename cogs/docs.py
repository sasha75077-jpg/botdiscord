"""Публикация документации в Discord.

Один компактный эмбед с кнопками на оба адреса панели:
/post_docs — опубликовать его в канале (по умолчанию в сохранённом/текущем).
Кнопки ведут сразу на страницу документации.
"""

from __future__ import annotations

from typing import Optional

import discord
from discord import app_commands
from discord.ext import commands

from config import GUILD_ID, GUILD_IDS_LIST
from database import get_setting, set_setting
from cogs.admin_panel import parse_admin_role_ids

GUILD_OBJECTS = [discord.Object(id=g) for g in GUILD_IDS_LIST] or [discord.Object(id=GUILD_ID)]

DOCS_CHANNEL_KEY = "docs_channel_id"
PAGES_DOCS_URL = "https://sasha75077-jpg.github.io/botdiscord/#/docs"
WORKER_DOCS_URL = "https://melancholia-panel.sasha75077.workers.dev/#/docs"

OWNER_IDS = (335065897398042626, 540527921429741579)


async def _can_manage_docs(interaction: discord.Interaction) -> bool:
    if interaction.guild is None:
        return False
    if interaction.user.id in OWNER_IDS:
        return True
    member = interaction.user
    if not isinstance(member, discord.Member):
        member = interaction.guild.get_member(interaction.user.id)
        if member is None:
            try:
                member = await interaction.guild.fetch_member(interaction.user.id)
            except discord.HTTPException:
                return False
    if member.guild_permissions.administrator:
        return True
    role_ids = parse_admin_role_ids(str(await get_setting("admin_role_ids") or ""))
    return any(member.get_role(rid) is not None for rid in role_ids)


def build_docs_embed() -> discord.Embed:
    embed = discord.Embed(
        title="📚 MajesticBotFam — документация",
        description=(
            "Всё по игре и администрированию собрано на сайте. "
            "Нажми кнопку ниже, чтобы открыть документацию на нужной панели."
        ),
        color=0x38BDF8,
    )
    embed.add_field(
        name="🎮 Игрокам",
        value=(
            "Заявки, `/контракт`, личные КД (тюнинг 2 ч, курьер еды 1 ч 30 мин), "
            "премии, ранги и повышения."
        ),
        inline=False,
    )
    embed.add_field(
        name="🛠 Администраторам",
        value=(
            "Проверка контрактов, активации и КД, заявки, бонусы, повышения, "
            "роли, уведомления и журнал действий."
        ),
        inline=False,
    )
    embed.add_field(
        name="❄️ Интерфейс",
        value="Зимний вайб и тема переключаются в шапке панели; состояние сохраняется.",
        inline=False,
    )
    embed.set_footer(text="MajesticBotFam Panel · GitHub Pages — основная панель, Worker — резервная")
    return embed


class DocsLinkView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)
        self.add_item(
            discord.ui.Button(
                label="GitHub Pages · документация",
                url=PAGES_DOCS_URL,
                style=discord.ButtonStyle.link,
                emoji="📘",
            )
        )
        self.add_item(
            discord.ui.Button(
                label="Worker · документация",
                url=WORKER_DOCS_URL,
                style=discord.ButtonStyle.link,
                emoji="📗",
            )
        )


class DocsCog(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot

    @app_commands.command(
        name="post_docs",
        description="Опубликовать эмбед документации с кнопками (админ)",
    )
    @app_commands.guilds(*GUILD_OBJECTS)
    @app_commands.describe(channel="Канал публикации (по умолчанию — сохранённый или текущий)")
    @app_commands.check(_can_manage_docs)
    async def post_docs(
        self,
        interaction: discord.Interaction,
        channel: Optional[discord.TextChannel] = None,
    ):
        await interaction.response.defer(ephemeral=True)
        guild = interaction.guild
        if guild is None:
            return await interaction.followup.send("❌ Только на сервере.", ephemeral=True)

        target = channel
        if target is None:
            raw = await get_setting(DOCS_CHANNEL_KEY, str(guild.id))
            if raw:
                try:
                    target = guild.get_channel(int(raw)) or await guild.fetch_channel(int(raw))
                except (ValueError, discord.HTTPException):
                    target = None
        if target is None:
            target = interaction.channel
        if target is None:
            return await interaction.followup.send("❌ Канал не найден.", ephemeral=True)

        try:
            await target.send(embed=build_docs_embed(), view=DocsLinkView())
        except discord.Forbidden:
            return await interaction.followup.send("❌ Нет прав писать в этот канал.", ephemeral=True)

        await set_setting(DOCS_CHANNEL_KEY, str(target.id), str(guild.id))
        await interaction.followup.send(
            f"✅ Документация опубликована: {target.mention}", ephemeral=True
        )


async def setup(bot: commands.Bot):
    await bot.add_cog(DocsCog(bot))
