"""Активация контрактов и КД: кнопки в Discord поверх API/D1.

Источник истины — Worker API. Бот только показывает состояние и шлёт
команды activate/complete/remind; локального зеркала нет.
"""
import asyncio

import discord
from discord import app_commands
from discord.ext import commands

from config import GUILD_IDS_LIST, GUILD_ID
from services.api_http import api_get, api_post

try:
    GUILD_OBJECTS = [discord.Object(id=g) for g in GUILD_IDS_LIST] or [discord.Object(id=GUILD_ID)]
except Exception:
    GUILD_OBJECTS = []

FALLBACK_TYPES = [
    ("дары-моря", "Дары моря", "government"),
    ("металлургия-сдача", "Металлургия — сдача", "government"),
    ("металлургия-добыча", "Металлургия — добыча", "government"),
    ("товары", "Товары", "government"),
    ("ателье", "Ателье", "government"),
    ("тюнинг", "Тюнинг", "personal"),
    ("курьер-еды", "Курьер еды", "personal"),
]


def _fmt_left(seconds: int) -> str:
    if not seconds or seconds <= 0:
        return "Готово"
    h, rem = divmod(int(seconds), 3600)
    m, s = divmod(rem, 60)
    parts = []
    if h:
        parts.append(f"{h}ч")
    if m:
        parts.append(f"{m}м")
    if s or not parts:
        parts.append(f"{s}с")
    return " ".join(parts)


async def _get(path: str):
    try:
        return await asyncio.to_thread(api_get, path, 20, None, 1)
    except Exception as e:
        print("[Activations] GET failed:", repr(e))
        return None


async def _post(path: str, payload: dict):
    try:
        return await asyncio.to_thread(api_post, path, payload, 20, None, 0, "POST")
    except Exception as e:
        print("[Activations] POST failed:", repr(e))
        return {"error": str(e)}


async def _config(guild_id: str) -> dict:
    data = await _get(f"/guilds/{guild_id}/contract-activations/config")
    return data or {}


async def _list(guild_id: str) -> list:
    data = await _get(f"/guilds/{guild_id}/contract-activations")
    if isinstance(data, dict):
        return data.get("activations") or []
    return data or []


async def build_panel_embed(guild_id: str) -> tuple[discord.Embed, list]:
    cfg = await _config(guild_id)
    types = cfg.get("contract_types") or [
        {"type": t, "label": l, "scope": s} for t, l, s in FALLBACK_TYPES
    ]
    rows = await _list(guild_id)
    by_type: dict[str, dict] = {}
    for r in rows:
        if r.get("status") == "active":
            by_type[r.get("contract_type")] = r

    embed = discord.Embed(
        title="🟢 Активация контрактов",
        description="Выберите тип контракта и нажмите нужную кнопку.",
        color=0x9B7BFF,
    )
    for t in types:
        row = by_type.get(t["type"])
        if row:
            who = f"Кто активировал: <@{row['activated_by']}>" if row.get("activated_by") else "Кто активировал: —"
            value = f"**Активен**\n{who}"
        else:
            value = "✅ Свободен"
        embed.add_field(
            name=f"{t['label']} ({'личный' if t.get('scope') == 'personal' else 'гос'})",
            value=value,
            inline=True,
        )
    return embed, types


async def _apply_action(interaction: discord.Interaction, contract_type: str, action: str, target: str | None = None):
    guild_id = str(interaction.guild_id)
    path = f"/guilds/{guild_id}/contract-activations/{action}"
    payload: dict = {"contract_type": contract_type}
    if target:
        payload["discord_id"] = target
    result = await _post(path, payload)
    if isinstance(result, dict) and result.get("error"):
        await interaction.response.send_message(f"❌ {result['error']}", ephemeral=True)
        return

    labels = {
        "activate": "активирован",
        "complete": "завершён, КД запущен",
        "remind": "оповещение отправлено",
    }
    await interaction.response.send_message(
        f"✅ Контракт **{contract_type}**: {labels.get(action, action)}.", ephemeral=True
    )
    if action in ("activate", "complete"):
        try:
            embed, _ = await build_panel_embed(guild_id)
            await interaction.message.edit(embed=embed, view=ActivationPanelView())
        except Exception as e:
            print("[Activations] panel refresh failed:", repr(e))


class ActivationTypeSelect(discord.ui.Select):
    def __init__(self, types: list):
        options = [
            discord.SelectOption(
                label=t["label"][:100],
                value=t["type"],
                description=("Личный" if t.get("scope") == "personal" else "Гос")[:100],
            )
            for t in types[:25]
        ] or [discord.SelectOption(label="Нет типов", value="")]
        super().__init__(
            placeholder="Выберите контракт", min_values=1, max_values=1,
            options=options, custom_id="act:type_select",
        )

    async def callback(self, interaction: discord.Interaction):
        view = self.view
        assert isinstance(view, ActivationPanelView)
        view.contract_type = self.values[0]
        cfg = await _config(str(interaction.guild_id))
        chosen = next((t for t in cfg.get("contract_types", []) if t["type"] == view.contract_type), None)
        view.is_personal = bool(chosen and chosen.get("scope") == "personal")
        await interaction.response.defer(ephemeral=True)
        try:
            embed, _ = await build_panel_embed(str(interaction.guild_id))
            await interaction.message.edit(embed=embed, view=view)
        except Exception as e:
            print("[Activations] select redraw failed:", repr(e))


class ActivationPanelView(discord.ui.View):
    def __init__(self, types: list | None = None):
        super().__init__(timeout=None)
        self.contract_type = ""
        self.is_personal = False
        self.add_item(ActivationTypeSelect(types or []))

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if not isinstance(interaction.user, discord.Member):
            await interaction.response.send_message("❌ Только на сервере.", ephemeral=True)
            return False
        if not interaction.user.guild_permissions.administrator:
            await interaction.response.send_message("❌ Нет прав.", ephemeral=True)
            return False
        return True

    async def _chosen(self, interaction: discord.Interaction) -> str | None:
        if self.contract_type:
            return self.contract_type
        await interaction.response.send_message("❌ Сначала выберите тип контракта.", ephemeral=True)
        return None

    @discord.ui.button(label="Активировать", style=discord.ButtonStyle.success, custom_id="act:activate")
    async def activate_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        contract_type = await self._chosen(interaction)
        if not contract_type:
            return
        # Личный контракт всегда привязывается к нажавшему (бот передаёт его ID).
        await _apply_action(interaction, contract_type, "activate", str(interaction.user.id))

    @discord.ui.button(label="Завершить", style=discord.ButtonStyle.primary, custom_id="act:complete")
    async def complete_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        contract_type = await self._chosen(interaction)
        if contract_type:
            await _apply_action(interaction, contract_type, "complete")

    @discord.ui.button(label="Напомнить", style=discord.ButtonStyle.secondary, custom_id="act:remind")
    async def remind_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        contract_type = await self._chosen(interaction)
        if contract_type:
            await _apply_action(interaction, contract_type, "remind")

    @discord.ui.button(label="Обновить", style=discord.ButtonStyle.secondary, custom_id="act:refresh")
    async def refresh_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        embed, types = await build_panel_embed(str(interaction.guild_id))
        await interaction.response.edit_message(embed=embed, view=ActivationPanelView(types))


class CooldownEditModal(discord.ui.Modal, title="Правка личного КД"):
    hours = discord.ui.TextInput(label="Часы", placeholder="0", required=False, max_length=3, default="0")
    minutes = discord.ui.TextInput(label="Минуты", placeholder="30", required=False, max_length=2, default="30")

    def __init__(self, activation_id: int, guild_id: str):
        super().__init__()
        self.activation_id = activation_id
        self.guild_id = guild_id

    async def on_submit(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        result = await _post(
            f"/guilds/{self.guild_id}/contract-activations/edit-cooldown",
            {
                "id": self.activation_id,
                "hours": int(str(self.hours) or 0),
                "minutes": int(str(self.minutes) or 0),
                "discord_id": str(interaction.user.id),
            },
        )
        if isinstance(result, dict) and result.get("error"):
            await interaction.followup.send(f"❌ {result['error']}", ephemeral=True)
            return
        await interaction.followup.send("✅ Личный КД обновлён.", ephemeral=True)


class MyCooldownSelect(discord.ui.Select):
    def __init__(self, rows: list):
        options = [
            discord.SelectOption(
                label=str(r.get("contract_label") or r.get("contract_type"))[:100],
                value=str(r["id"]),
            )
            for r in rows[:25]
        ]
        super().__init__(placeholder="Выберите КД", options=options, custom_id="mycd:select")

    async def callback(self, interaction: discord.Interaction):
        assert isinstance(self.view, MyCooldownsView)
        self.view.selected_id = int(self.values[0])
        await interaction.response.defer(ephemeral=True)


class MyCooldownsView(discord.ui.View):
    def __init__(self, rows: list, guild_id: str):
        super().__init__(timeout=180)
        self.guild_id = guild_id
        self.selected_id: int | None = None
        self.add_item(MyCooldownSelect(rows))

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        return True

    @discord.ui.button(label="Изменить КД", style=discord.ButtonStyle.secondary, custom_id="mycd:edit")
    async def edit_btn(self, interaction: discord.Interaction, button: discord.ui.Button):
        if self.selected_id is None:
            await interaction.response.send_message("❌ Сначала выберите КД.", ephemeral=True)
            return
        await interaction.response.send_modal(CooldownEditModal(self.selected_id, self.guild_id))


class ContractActivationsCog(commands.Cog):
    def __init__(self, bot: commands.Bot):
        self.bot = bot
        self.bot.add_view(ActivationPanelView())

    @app_commands.command(name="активации", description="Панель активации контрактов и КД (админ)")
    @app_commands.guilds(*GUILD_OBJECTS)
    async def activations_panel(self, interaction: discord.Interaction):
        if not interaction.user.guild_permissions.administrator:
            await interaction.response.send_message("❌ Нет прав.", ephemeral=True)
            return
        await interaction.response.defer()
        embed, types = await build_panel_embed(str(interaction.guild_id))
        await interaction.followup.send(embed=embed, view=ActivationPanelView(types))

    @app_commands.command(name="кд", description="Мои личные контракты и откаты")
    @app_commands.guilds(*GUILD_OBJECTS)
    async def my_cooldowns(self, interaction: discord.Interaction):
        await interaction.response.defer(ephemeral=True)
        guild_id = str(interaction.guild_id)
        rows = await _list(guild_id)
        mine = [r for r in rows if r.get("scope") == "personal" and str(r.get("discord_id")) == str(interaction.user.id)]
        embed = discord.Embed(title="⏱ Мои личные контракты и КД", color=0x9B7BFF)
        for r in mine:
            left = _fmt_left(r.get("remaining_seconds") or 0)
            status = "Активен" if r.get("status") == "active" else f"Откат: {left}"
            embed.add_field(name=r.get("contract_label") or r.get("contract_type"), value=status, inline=True)
        if not embed.fields:
            embed.description = "Активных личных контрактов и откатов нет."
        cooldowns = [r for r in mine if r.get("status") == "completed"]
        view = MyCooldownsView(cooldowns, guild_id) if cooldowns else None
        await interaction.followup.send(embed=embed, view=view, ephemeral=True)


async def setup(bot: commands.Bot):
    await bot.add_cog(ContractActivationsCog(bot))
