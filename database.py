import os
import sqlite3
import asyncio
import aiosqlite

from config import DB_PATH as CONFIG_DB_PATH


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = CONFIG_DB_PATH or os.path.join(BASE_DIR, "bot.db")

BUSY_TIMEOUT_MS = 5000


class UniqueViolation(Exception):
    pass


async def _connect():
    db = await aiosqlite.connect(DB_PATH, timeout=BUSY_TIMEOUT_MS / 1000)
    db.row_factory = aiosqlite.Row

    await db.execute("PRAGMA foreign_keys = ON;")
    await db.execute("PRAGMA journal_mode = WAL;")
    await db.execute("PRAGMA synchronous = NORMAL;")
    await db.execute(f"PRAGMA busy_timeout = {BUSY_TIMEOUT_MS};")

    return db


async def init_db():
    """Инициализация базы данных (создание таблиц если их нет)"""
    db = await _connect()
    try:
        # Проверить есть ли новая схема (multi-guild)
        async with db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='guilds'") as cursor:
            guilds_table_exists = await cursor.fetchone() is not None

        if not guilds_table_exists:
            print("⚠️  Обнаружена старая схема БД. Выполните миграцию: python migrate_to_v2.py")
            # Загрузить старую схему для совместимости
            with open("models/schema.sql", "r", encoding="utf-8") as f:
                schema = f.read()
            await db.executescript(schema)
        else:
            print("✅ Обнаружена новая схема БД (multi-guild)")

        await db.commit()
    finally:
        await db.close()


async def migrate_db():
    """Дополнительные миграции для обновления схемы"""
    db = await _connect()
    try:
        # Проверить есть ли таблица guilds
        async with db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='guilds'") as cursor:
            has_guilds = await cursor.fetchone() is not None

        if not has_guilds:
            print("⚠️  Таблица guilds не найдена. Пропускаем дополнительные миграции.")
            return

        # Индекс «одна активная премия за неделю».
        # Действует ТОЛЬКО на отчёты с заполненной неделей: импорт с сайта
        # даёт NEW-отчёты без week_start/week_end (реальные разные заявки),
        # и без условия по неделям они считались бы дублями и роняли индекс.
        # Сначала снимаем старую версию индекса (иначе IF NOT EXISTS пропустит).
        try:
            await db.execute(
                "DROP INDEX IF EXISTS ux_bonus_reports_week_active")
        except Exception:
            pass
        try:
            await db.execute("""
                CREATE UNIQUE INDEX IF NOT EXISTS ux_bonus_reports_week_active
                ON bonus_reports(guild_id, discord_id, week_start, week_end)
                WHERE status IN ('NEW','TAKEN','APPROVED')
                  AND week_start IS NOT NULL AND week_start != ''
                  AND week_end IS NOT NULL AND week_end != '';
            """)
        except Exception as e:
            print(f"⚠️  ux_bonus_reports_week_active: не создан ({e})")

        # site_id для связи локальных заявок с панелью
        try:
            await db.execute("ALTER TABLE applications ADD COLUMN site_id INTEGER")
        except Exception:
            pass  # колонка уже есть

        # site_id для контрактов с сайта
        try:
            await db.execute("ALTER TABLE contracts ADD COLUMN site_id INTEGER")
        except Exception:
            pass  # колонка уже есть

        # answers (JSON ответов) для заявок с сайта/модалки
        try:
            await db.execute("ALTER TABLE applications ADD COLUMN answers TEXT")
        except Exception:
            pass  # колонка уже есть

        # permissions: роль recruiter в CHECK (старые БД без нее)
        # Плюс восстановление: если users/permissions пропали, а *_new остались
        try:
            async with db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('permissions', 'permissions_new', 'users', 'users_new')") as cursor:
                have = {r[0] for r in await cursor.fetchall()}
            if 'permissions' not in have and 'permissions_new' in have:
                await db.execute("ALTER TABLE permissions_new RENAME TO permissions")
                print("✅ permissions: восстановлена из permissions_new")
                async with db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('permissions', 'permissions_new', 'users', 'users_new')") as cursor:
                    have = {r[0] for r in await cursor.fetchall()}
            if 'users' not in have and 'users_new' in have:
                await db.execute("DROP VIEW IF EXISTS v_contract_value")
                await db.execute("ALTER TABLE users_new RENAME TO users")
                print("✅ users: восстановлена из users_new")
                async with db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('permissions', 'permissions_new', 'users', 'users_new')") as cursor:
                    have = {r[0] for r in await cursor.fetchall()}
        except Exception as e:
            print(f"⚠️  recover check: {e}")

        try:
            async with db.execute("SELECT sql FROM sqlite_master WHERE name='permissions'") as cursor:
                prow = await cursor.fetchone()
            if prow and "'recruiter'" not in (prow[0] or ''):
                await db.execute("DROP TABLE IF EXISTS permissions_new")
                await db.execute("""CREATE TABLE permissions_new (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    guild_id TEXT NOT NULL,
                    discord_id TEXT NOT NULL,
                    role TEXT NOT NULL CHECK(role IN ('owner', 'admin', 'recruiter', 'user')),
                    granted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    granted_by TEXT,
                    FOREIGN KEY (guild_id) REFERENCES guilds(guild_id) ON DELETE CASCADE,
                    UNIQUE(guild_id, discord_id))""")
                await db.execute(
                    "INSERT INTO permissions_new (id, guild_id, discord_id, role, granted_at, granted_by)"
                    " SELECT id, guild_id, discord_id, role, granted_at, granted_by FROM permissions")
                async with db.execute("SELECT COUNT(*) FROM permissions") as c1, \
                           db.execute("SELECT COUNT(*) FROM permissions_new") as c2:
                    n_old = (await c1.fetchone())[0]
                    n_new = (await c2.fetchone())[0]
                if n_new < n_old:
                    raise RuntimeError(f"permissions copy mismatch {n_new} < {n_old}")
                await db.execute("DROP TABLE permissions")
                await db.execute("ALTER TABLE permissions_new RENAME TO permissions")
                print("✅ permissions: добавлен recruiter в CHECK")
        except Exception as e:
            print(f"⚠️  permissions migrate: {e}")

        # users: раздельные строки на сервер (UNIQUE discord_id+guild_id)
        try:
            async with db.execute("SELECT sql FROM sqlite_master WHERE name='users'") as cursor:
                urow = await cursor.fetchone()
            norm = (urow[0] or '').replace(" ", "").replace("\n", "").replace('"', '') if urow else ''
            if urow and "UNIQUE(discord_id,guild_id)" not in norm:
                await db.execute("DROP TABLE IF EXISTS users_new")
                await db.execute("""CREATE TABLE users_new (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    discord_id TEXT NOT NULL,
                    guild_id TEXT NOT NULL DEFAULT '',
                    current_rank_id INTEGER,
                    surname_changed INTEGER DEFAULT 0,
                    family_total INTEGER DEFAULT 0,
                    tuning_total INTEGER DEFAULT 0,
                    static TEXT,
                    UNIQUE(discord_id, guild_id))""")
                await db.execute(
                    "INSERT INTO users_new (discord_id, guild_id, current_rank_id, surname_changed,"
                    " family_total, tuning_total, static)"
                    " SELECT discord_id, COALESCE(guild_id, '880440495233454080'),"
                    " current_rank_id, surname_changed, family_total, tuning_total, static FROM users")
                async with db.execute("SELECT COUNT(*) FROM users") as c1, \
                           db.execute("SELECT COUNT(*) FROM users_new") as c2:
                    n_old = (await c1.fetchone())[0]
                    n_new = (await c2.fetchone())[0]
                if n_new < n_old:
                    raise RuntimeError(f"users copy mismatch {n_new} < {n_old}")
                await db.execute("DROP VIEW IF EXISTS v_contract_value")
                await db.execute("DROP TABLE users")
                await db.execute("ALTER TABLE users_new RENAME TO users")
                print("✅ users: разделение по серверам")
        except Exception as e:
            print(f"⚠️  users migrate: {e}")

        # взятие и напоминания
        for ddl in (
            "ALTER TABLE contracts ADD COLUMN claimed_by TEXT",
            "ALTER TABLE contracts ADD COLUMN claimed_at TEXT",
            "ALTER TABLE contracts ADD COLUMN nudged_at TEXT",
            "ALTER TABLE applications ADD COLUMN nudged_at TEXT",
            "ALTER TABLE bonus_reports ADD COLUMN site_id INTEGER",
            "ALTER TABLE promotion_reports ADD COLUMN guild_id TEXT",
            "ALTER TABLE promotion_reports ADD COLUMN site_external_id TEXT",
            "ALTER TABLE promotion_reports ADD COLUMN contracts_json TEXT",
            "ALTER TABLE promo_credits ADD COLUMN guild_id TEXT",
        ):
            try:
                await db.execute(ddl)
            except Exception:
                pass  # колонка уже есть

        # v_contract_value: только на новых таблицах (иначе премии не видят новые контракты)
        try:
            async with db.execute("SELECT sql FROM sqlite_master WHERE name='v_contract_value'") as cursor:
                vrow = await cursor.fetchone()
            vsql = (vrow[0] if vrow and vrow[0] else "") if vrow else ""
            if not vrow or '"contracts_old"' in vsql or "'курьер-еды'" not in vsql:
                import os as _os
                _base = os.path.dirname(os.path.abspath(__file__))
                _vf = os.path.join(_base, "models", "v_contract_value.sql")
                with open(_vf, "r", encoding="utf-8") as _f:
                    _vsql = _f.read()
                await db.execute("DROP VIEW IF EXISTS v_contract_value")
                await db.executescript(_vsql)
                print("✅ v_contract_value: пересоздана на новых таблицах")
        except Exception as e:
            print(f"⚠️  v_contract_value migrate: {e}")

        # promo_credits: колонки аннулирования (функция void_promo_credits_by_contract
        # обращается к ним, но в таблице их не было — падала бы при вызове)
        for ddl in (
            "ALTER TABLE promo_credits ADD COLUMN voided INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE promo_credits ADD COLUMN voided_by TEXT",
            "ALTER TABLE promo_credits ADD COLUMN voided_reason TEXT",
            "ALTER TABLE promo_credits ADD COLUMN voided_at TEXT",
        ):
            try:
                await db.execute(ddl)
            except Exception:
                pass  # колонка уже есть

        # admin_only: ранг выдаётся только администратором (роль в Discord),
        # а не начисляется за контракты. Старые «недостижимые» числа больше не нужны.
        for tname in ("rank_requirements_main", "rank_requirements_alt"):
            try:
                await db.execute(
                    f"ALTER TABLE {tname} ADD COLUMN admin_only INTEGER NOT NULL DEFAULT 0")
            except Exception:
                pass  # колонка уже есть

        # rank_requirements_*: снять легаси-FK на ranks_old.
        # ranks_old содержит только старые ранги одной гильдии (id 3-10), а ranks —
        # мультигильдийная, где у других серверов id выше (11-18). Из-за этого
        # вставка требований для не-Melancholia падала по FOREIGN KEY.
        for tname, extra_ddl, extra_cols in (
            ("rank_requirements_main", "", ""),
            ("rank_requirements_alt",
             ", tuning_contracts INTEGER NOT NULL DEFAULT 0"
             ", require_surname_change INTEGER NOT NULL DEFAULT 0",
             ", tuning_contracts, require_surname_change"),
        ):
            try:
                async with db.execute(
                    "SELECT sql FROM sqlite_master WHERE type='table' AND name=?",
                    (tname,)) as cursor:
                    trow = await cursor.fetchone()
                tsql = (trow[0] or "") if trow else ""
                if "ranks_old" not in tsql:
                    continue  # таблицы нет или FK уже убран
                await db.execute(f"DROP TABLE IF EXISTS {tname}_new")
                await db.execute(f"""CREATE TABLE {tname}_new (
                    rank_from INTEGER NOT NULL,
                    rank_to INTEGER NOT NULL,
                    family_contracts INTEGER NOT NULL DEFAULT 0{extra_ddl},
                    PRIMARY KEY (rank_from, rank_to))""")
                await db.execute(
                    f"INSERT OR IGNORE INTO {tname}_new"
                    f" (rank_from, rank_to, family_contracts{extra_cols})"
                    f" SELECT rank_from, rank_to, family_contracts{extra_cols} FROM {tname}")
                async with db.execute(f"SELECT COUNT(*) FROM {tname}") as c1, \
                           db.execute(f"SELECT COUNT(*) FROM {tname}_new") as c2:
                    n_old = (await c1.fetchone())[0]
                    n_new = (await c2.fetchone())[0]
                if n_new < n_old:
                    raise RuntimeError(f"{tname} copy mismatch {n_new} < {n_old}")
                await db.execute(f"DROP TABLE {tname}")
                await db.execute(f"ALTER TABLE {tname}_new RENAME TO {tname}")
                print(f"✅ {tname}: снят легаси-FK на ranks_old")
            except Exception as e:
                print(f"⚠️  {tname} migrate: {e}")

        await db.commit()
    finally:
        await db.close()


async def register_guild(guild_id: str, guild_name: str, icon_url: str = None):
    """Зарегистрировать сервер Discord в базе данных"""
    db = await _connect()
    try:
        await db.execute("""
            INSERT INTO guilds (guild_id, guild_name, icon_url, is_active)
            VALUES (?, ?, ?, 1)
            ON CONFLICT(guild_id) DO UPDATE SET
                guild_name = excluded.guild_name,
                icon_url = excluded.icon_url
        """, (guild_id, guild_name, icon_url))
        await db.commit()
        print(f"✅ Сервер зарегистрирован: {guild_name} ({guild_id})")
    finally:
        await db.close()


async def is_module_enabled(guild_id: str, module_name: str) -> bool:
    """Проверить включен ли модуль на сервере"""
    db = await _connect()
    try:
        async with db.execute(
            "SELECT is_enabled FROM guild_modules WHERE guild_id = ? AND module_name = ?",
            (guild_id, module_name)
        ) as cursor:
            row = await cursor.fetchone()
            return bool(row["is_enabled"]) if row else True  # По умолчанию включено
    finally:
        await db.close()


async def execute(query: str, params: tuple = ()):
    db = await _connect()
    try:
        await db.execute(query, params)
        await db.commit()
    except sqlite3.IntegrityError as e:
        raise UniqueViolation(str(e)) from e
    finally:
        await db.close()


async def fetch_one(query: str, params: tuple = ()):
    db = await _connect()
    try:
        async with db.execute(query, params) as cursor:
            row = await cursor.fetchone()
            return dict(row) if row is not None else None
    finally:
        await db.close()


async def fetch_all(query: str, params: tuple = ()):
    db = await _connect()
    try:
        async with db.execute(query, params) as cursor:
            rows = await cursor.fetchall()
            return [dict(r) for r in rows]
    finally:
        await db.close()


async def insert_contract_if_new(row: dict, sync: bool = True):
    """Вставить контракт если его еще нет (для импорта из Google Sheets).

    sync=False нужен бота-команде: она сама пошлет синк после публикации
    скриншотов в Discord, чтобы в панель ушли постоянные CDN-ссылки.
    """
    guild_id = row.get("guild_id")
    if not guild_id:
        print("⚠️  guild_id не указан в контракте, пропускаем")
        return

    params_check = (
        guild_id,
        row.get("ts"),
        row.get("discord_id"),
        row.get("contract_type"),
    )
    existing = await fetch_one(
        "SELECT id FROM contracts WHERE guild_id=? AND ts=? AND discord_id=? AND contract_type=?",
        params_check
    )

    if existing:
        # Обновить существующий контракт
        await execute("""
            UPDATE contracts SET
                channel_id=?, discord_message_id=?, attachment_urls=?,
                msk_date=?, details=?, price=?, fish_type=?, fish_qty=?,
                ore_type=?, m_iron=?, m_silver=?, m_copper=?, m_tin=?, m_gold=?,
                goods_delivery=?, goods_loading=?, atelier_total_uniforms=?,
                marketplace_links_count=?, wn_category=?, wn_screenshots_count=?,
                tuning_has_screenshot=?, msk_date_iso=?, source_status=?
            WHERE guild_id=? AND ts=? AND discord_id=? AND contract_type=?
        """, (
            row.get("channel_id"),
            row.get("discord_message_id"),
            row.get("attachment_urls"),
            row.get("msk_date"),
            row.get("details"),
            row.get("price", 0),
            row.get("fish_type"),
            row.get("fish_qty", 0),
            row.get("ore_type"),
            row.get("m_iron", 0),
            row.get("m_silver", 0),
            row.get("m_copper", 0),
            row.get("m_tin", 0),
            row.get("m_gold", 0),
            row.get("goods_delivery"),
            row.get("goods_loading"),
            row.get("atelier_total_uniforms", 0),
            row.get("marketplace_links_count", 0),
            row.get("wn_category"),
            row.get("wn_screenshots_count", 0),
            row.get("tuning_has_screenshot"),
            row.get("msk_date_iso"),
            row.get("status", ""),
            guild_id,
            row.get("ts"),
            row.get("discord_id"),
            row.get("contract_type"),
        ))
    else:
        # Вставить новый контракт
        await execute("""
            INSERT INTO contracts (
                guild_id, ts, discord_id, contract_type, channel_id, discord_message_id,
                attachment_urls, msk_date, details,
                price, fish_type, fish_qty, ore_type,
                m_iron, m_silver, m_copper, m_tin, m_gold,
                goods_delivery, goods_loading,
                atelier_total_uniforms, marketplace_links_count,
                wn_category, wn_screenshots_count, tuning_has_screenshot,
                msk_date_iso, source_status, confirm_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
        """, (
            guild_id,
            row.get("ts"),
            row.get("discord_id"),
            row.get("contract_type"),
            row.get("channel_id"),
            row.get("discord_message_id"),
            row.get("attachment_urls"),
            row.get("msk_date"),
            row.get("details"),
            row.get("price", 0),
            row.get("fish_type"),
            row.get("fish_qty", 0),
            row.get("ore_type"),
            row.get("m_iron", 0),
            row.get("m_silver", 0),
            row.get("m_copper", 0),
            row.get("m_tin", 0),
            row.get("m_gold", 0),
            row.get("goods_delivery"),
            row.get("goods_loading"),
            row.get("atelier_total_uniforms", 0),
            row.get("marketplace_links_count", 0),
            row.get("wn_category"),
            row.get("wn_screenshots_count", 0),
            row.get("tuning_has_screenshot"),
            row.get("msk_date_iso"),
            row.get("status", ""),
        ))

    # Синхронизация с облачной панелью (не роняет бота при ошибке сети)
    if not sync:
        return
    try:
        from services.api_sync import queue_contract_sync
        cur = await fetch_one(
            "SELECT confirm_status, price FROM contracts WHERE guild_id=? AND ts=? AND discord_id=? AND contract_type=?",
            (guild_id, row.get("ts"), row.get("discord_id"), row.get("contract_type"))
        )
        usr = await fetch_one(
            "SELECT static FROM users WHERE discord_id=? AND guild_id=?",
            (row.get("discord_id"), guild_id),
        )
        queue_contract_sync(
            guild_id,
            row.get("ts"),
            row.get("discord_id"),
            row.get("contract_type"),
            price=((cur or {}).get("price") or row.get("price", 0)),
            status=((cur or {}).get("confirm_status") or "PENDING"),
            static=((usr or {}).get("static")),
            attachments=row.get("attachment_urls") or None,
        )
    except Exception as e:
        print(f"[api_sync] warn: {e}")


async def get_setting(key: str, guild_id: str = None):
    """Получить настройку (для конкретного сервера или глобальную)"""
    if guild_id:
        # Новая схема - настройки по серверам
        row = await fetch_one(
            "SELECT setting_value FROM guild_settings WHERE guild_id = ? AND setting_key = ?",
            (guild_id, key)
        )
        return row["setting_value"] if row else None
    else:
        # Старая схема - глобальные настройки
        row = await fetch_one("SELECT value FROM settings WHERE key = ?", (key,))
        return row["value"] if row else None


async def set_setting(key: str, value: str, guild_id: str = None):
    """Установить настройку (для конкретного сервера или глобальную)"""
    if guild_id:
        # Новая схема
        await execute(
            """
            INSERT INTO guild_settings(guild_id, setting_key, setting_value, updated_at)
            VALUES(?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(guild_id, setting_key) DO UPDATE SET
                setting_value = excluded.setting_value,
                updated_at = CURRENT_TIMESTAMP
            """,
            (guild_id, key, value)
        )
        # Пуш на сайт (там побеждает свежий updated_at)
        try:
            from services.api_sync import queue_sync
            queue_sync(f"/guilds/{guild_id}/settings", {"settings": {key: value}}, method="PUT")
        except Exception as e:
            print(f"[api_sync] warn setting: {e}")
    else:
        # Старая схема
        await execute(
            "INSERT OR REPLACE INTO settings(key, value) VALUES(?, ?)",
            (key, value)
        )


def row_to_dict(row):
    return dict(row) if row is not None else None


# ============================================================================
# Управление ролями и правами доступа
# ============================================================================

async def get_user_role(discord_id: str, guild_id: str, owner_discord_id: str = None) -> str:
    """
    Получить роль пользователя на сервере.

    Args:
        discord_id: Discord ID пользователя
        guild_id: ID сервера
        owner_discord_id: Discord ID владельца бота (для проверки owner)

    Returns:
        'owner', 'admin', 'recruiter' или 'user'
    """
    # Проверить является ли пользователь owner
    if owner_discord_id and discord_id == owner_discord_id:
        return 'owner'

    # Проверить в БД
    row = await fetch_one(
        "SELECT role FROM permissions WHERE guild_id = ? AND discord_id = ?",
        (guild_id, discord_id)
    )

    if row:
        return row["role"]

    # По умолчанию - user
    return 'user'


async def set_user_role(guild_id: str, discord_id: str, role: str, granted_by: str = None):
    """
    Назначить роль пользователю на сервере.

    Args:
        guild_id: ID сервера
        discord_id: Discord ID пользователя
        role: Роль ('owner', 'admin', 'recruiter', 'user')
        granted_by: Discord ID того кто назначил роль

    Raises:
        ValueError: Если роль невалидна
    """
    valid_roles = ['owner', 'admin', 'recruiter', 'user']
    if role not in valid_roles:
        raise ValueError(f"Невалидная роль: {role}. Допустимые: {', '.join(valid_roles)}")

    await execute(
        """
        INSERT INTO permissions (guild_id, discord_id, role, granted_by, granted_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(guild_id, discord_id) DO UPDATE SET
            role = excluded.role,
            granted_by = excluded.granted_by,
            granted_at = CURRENT_TIMESTAMP
        """,
        (guild_id, discord_id, role, granted_by)
    )


async def list_permissions(guild_id: str):
    """
    Получить список всех пользователей с ролями на сервере.

    Args:
        guild_id: ID сервера

    Returns:
        List[dict]: Список словарей с полями: discord_id, role, granted_at, granted_by
    """
    rows = await fetch_all(
        """
        SELECT discord_id, role, granted_at, granted_by
        FROM permissions
        WHERE guild_id = ?
        ORDER BY
            CASE role
                WHEN 'owner' THEN 1
                WHEN 'admin' THEN 2
                WHEN 'recruiter' THEN 3
                WHEN 'user' THEN 4
            END,
            granted_at DESC
        """,
        (guild_id,)
    )
    return rows


async def delete_permission(guild_id: str, discord_id: str):
    """
    Удалить роль пользователя на сервере.

    Args:
        guild_id: ID сервера
        discord_id: Discord ID пользователя

    Returns:
        bool: True если роль была удалена, False если не найдена
    """
    # Проверить существует ли роль
    existing = await fetch_one(
        "SELECT id FROM permissions WHERE guild_id = ? AND discord_id = ?",
        (guild_id, discord_id)
    )

    if not existing:
        return False

    await execute(
        "DELETE FROM permissions WHERE guild_id = ? AND discord_id = ?",
        (guild_id, discord_id)
    )
    return True


async def get_user_guilds(discord_id: str, owner_discord_id: str = None):
    """
    Получить список серверов где пользователь имеет доступ.

    Args:
        discord_id: Discord ID пользователя
        owner_discord_id: Discord ID владельца бота

    Returns:
        List[dict]: Список серверов с полями: guild_id, guild_name, role, icon_url
    """
    # Если owner - вернуть все серверы
    if owner_discord_id and discord_id == owner_discord_id:
        guilds = await fetch_all(
            """
            SELECT guild_id, guild_name, icon_url, is_active
            FROM guilds
            WHERE is_active = 1
            ORDER BY guild_name
            """
        )
        # Добавить роль owner ко всем серверам
        for guild in guilds:
            guild['role'] = 'owner'
        return guilds

    # Иначе вернуть серверы где есть роль
    guilds = await fetch_all(
        """
        SELECT g.guild_id, g.guild_name, g.icon_url, g.is_active, p.role
        FROM guilds g
        INNER JOIN permissions p ON g.guild_id = p.guild_id
        WHERE p.discord_id = ? AND g.is_active = 1
        ORDER BY
            CASE p.role
                WHEN 'admin' THEN 1
                WHEN 'recruiter' THEN 2
                WHEN 'user' THEN 3
            END,
            g.guild_name
        """,
        (discord_id,)
    )
    return guilds


# Алиасы для обратной совместимости
fetchone = fetch_one
fetchall = fetch_all
getsetting = get_setting
setsetting = set_setting


def insert_contract_if_new_sync(data):
    asyncio.run(insert_contract_if_new(data))
