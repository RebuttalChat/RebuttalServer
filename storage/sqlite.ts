/* eslint-disable @typescript-eslint/require-await */
// Async is a requirement for Storage Interface. maybe later we'll get async/await sorted here, but for now ignore it

import {
    type RoomStorage,
    type AccountStorage,
    type DeviceTrustStorage,
    type SeenMarkerStorage,
    type pluginData,
    type StoredMessage,
} from './types.ts';
import Sqlite, { type Database } from 'better-sqlite3';
import { type v0_shared_device_type } from '../protocol/iface/v0/shared.iface.ts';
import { type BackendStorageInterface } from './interface.ts';
import {
    parse_string_list,
    parse_replies,
    parse_reacts,
} from './parse.ts';

interface sqlite_message {
    idx: number,
    roomid: string,
    text: string,
    url: string,
    userid: string | null,
    username: string,
    type: string | null,
    tags: string,
    img: string,
    attachment: string | null,
    reply: string | null,
    reacts: string | null,
    created_at: number | null,
    edited_at: number | null,
}

interface sqlite_room {
    name: string,
    type: string,
    id: string,
    position: number,
    owner: string | null,
    members: string | null,
}

interface sqlite_user {
    id: string,
    name: string,
    email: string,
    passwordhash: string,
    avatar: string | null,
    groupid: string,
    hidden: number,
    two_factor_secret: string | null,
    public_seen: number | null,
}

interface sqlite_device_trust {
    conn_uuid: string;
    user_id: string;
    device_os: string;
    device_client: string;
    device_type: string;
    trusted_at: number;
    last_seen: number;
    last_full_2fa_at: number;
}

function sqldevice_to_device(row: sqlite_device_trust): DeviceTrustStorage {
    return {
        conn_uuid: row.conn_uuid,
        user_id: row.user_id,
        device: {
            os: row.device_os,
            client: row.device_client,
            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
            type: row.device_type as v0_shared_device_type,
        },
        trusted_at: row.trusted_at,
        last_seen: row.last_seen,
        last_full_2fa_at: row.last_full_2fa_at,
    };
}

function device_to_sqldevice(rec: DeviceTrustStorage): sqlite_device_trust {
    return {
        conn_uuid: rec.conn_uuid,
        user_id: rec.user_id,
        device_os: rec.device.os,
        device_client: rec.device.client,
        device_type: rec.device.type,
        trusted_at: rec.trusted_at,
        last_seen: rec.last_seen,
        last_full_2fa_at: rec.last_full_2fa_at,
    };
}

function sqluser_to_user(in_user: sqlite_user) {
    const account: AccountStorage = {
        id: in_user.id,
        name: in_user.name,
        password_hash: in_user.passwordhash,
        email: in_user.email,
        group: in_user.groupid,
        avatar: (in_user.avatar && in_user.avatar.length > 0) ? in_user.avatar : undefined,
        hidden: in_user.hidden == 1 ? true : false,
        two_factor_secret: (in_user.two_factor_secret && in_user.two_factor_secret.length > 0) ? in_user.two_factor_secret : undefined,
        public_seen: in_user.public_seen === null ? true : in_user.public_seen === 1,
    };
    return account;
}

function user_to_sqluser(in_user: AccountStorage) {
    const account: sqlite_user = {
        id: in_user.id,
        name: in_user.name,
        passwordhash: in_user.password_hash,
        email: in_user.email,
        groupid: in_user.group,
        avatar: (in_user.avatar && in_user.avatar.length > 0) ? in_user.avatar : null,
        hidden: in_user.hidden ? 1 : 0,
        two_factor_secret: (in_user.two_factor_secret && in_user.two_factor_secret.length > 0) ? in_user.two_factor_secret : null,
        public_seen: in_user.public_seen === false ? 0 : 1,
    };
    return account;
}

function sqlroom_to_room(in_room: sqlite_room): RoomStorage {
    return {
        id: in_room.id,
        name: in_room.name,
        type: in_room.type,
        position: in_room.position,
        owner: in_room.owner && in_room.owner.length > 0 ? in_room.owner : undefined,
        members: in_room.members ? parse_string_list(in_room.members) : [],
    };
}

function room_to_sqlroom(in_room: RoomStorage): sqlite_room {
    return {
        id: in_room.id,
        name: in_room.name,
        type: in_room.type,
        position: in_room.position,
        owner: in_room.owner ?? null,
        members: JSON.stringify(in_room.members ?? []),
    };
}
function parse_stored_attachments(raw: string | null): string[] {
    if (!raw) {
        return [];
    }
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
            return [];
        }
        return parsed
            .map((item: unknown) => {
                if (typeof item === 'string') return item;
                if (item && typeof item === 'object') {
                    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                    const rec = item as Record<string, unknown>;
                    if (typeof rec.path === 'string') return rec.path;
                    if (typeof rec.url === 'string') return rec.url;
                }
                return '';
            })
            .filter((p) => p.length > 0);
    } catch {
        return [];
    }
}

function sqlmessage_to_message(in_message: sqlite_message): StoredMessage {
    return {
        ref: {
            room_id: in_message.roomid,
            idx: in_message.idx,
        },
        text: in_message.text,
        url: parse_string_list(in_message.url),
        user_id: in_message.userid,
        user_name: in_message.username,
        type: in_message.type,
        tags: parse_string_list(in_message.tags),
        img: in_message.img ?? '',
        attachment: parse_stored_attachments(in_message.attachment),
        reply: parse_replies(in_message.reply),
        reacts: parse_reacts(in_message.reacts),
        created_at: in_message.created_at ?? 0,
        edited_at: in_message.edited_at ?? null,
    };
}

function message_to_sqlmessage(in_message: StoredMessage): sqlite_message {
    return {
        idx: in_message.ref.idx,
        roomid: in_message.ref.room_id,
        text: in_message.text,
        url: JSON.stringify(in_message.url),
        userid: in_message.user_id,
        username: in_message.user_name,
        type: in_message.type,
        tags: JSON.stringify(in_message.tags),
        img: in_message.img,
        attachment: JSON.stringify(in_message.attachment),
        reply: JSON.stringify(in_message.reply),
        reacts: JSON.stringify(in_message.reacts),
        created_at: in_message.created_at,
        edited_at: in_message.edited_at,
    };
}

type SqliteStorageInterface = BackendStorageInterface & {
    db: Database;
    file_name: string;
};

const sqlite_migrations: Array<{ version: number; up: (db: Database) => void }> = [
    {
        version: 1,
        up: (db) => {
            db.exec('CREATE TABLE IF NOT EXISTS user (id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, passwordhash TEXT NOT NULL, avatar TEXT, groupid TEXT NOT NULL, hidden INTEGER NOT NULL)');
            db.exec('CREATE TABLE IF NOT EXISTS room (id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, type TEXT NOT NULL, position INTEGER NOT NULL)');
            db.exec('CREATE TABLE IF NOT EXISTS messages (idx INTEGER NOT NULL, roomid TEXT NOT NULL, text TEXT, url TEXT, userid TEXT, username TEXT, type TEXT, tags TEXT, img TEXT)');
            db.exec('CREATE TABLE IF NOT EXISTS permission (perm TEXT NOT NULL, groupid TEXT NOT NULL)');
            db.exec('CREATE TABLE IF NOT EXISTS signup (groupid TEXT NOT NULL, id TEXT NOT NULL UNIQUE)');
            db.exec('CREATE TABLE IF NOT EXISTS plugin (plugin_name TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (plugin_name, key))');
        },
    },
    {
        version: 2,
        up: (db) => {
            db.exec('ALTER TABLE user ADD COLUMN two_factor_secret TEXT');
            db.exec('CREATE TABLE IF NOT EXISTS device_trust (conn_uuid TEXT PRIMARY KEY, user_id TEXT NOT NULL, device_os TEXT NOT NULL, device_client TEXT NOT NULL, device_type TEXT NOT NULL, trusted_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, last_full_2fa_at INTEGER NOT NULL)');
        },
    },
    {
        version: 3,
        up: (db) => {
            db.exec('ALTER TABLE user ADD COLUMN public_seen INTEGER DEFAULT 1');
            db.exec('ALTER TABLE room ADD COLUMN owner TEXT');
            db.exec('ALTER TABLE room ADD COLUMN members TEXT');
            db.exec('ALTER TABLE messages ADD COLUMN attachment TEXT');
            db.exec('ALTER TABLE messages ADD COLUMN reply TEXT');
            db.exec('ALTER TABLE messages ADD COLUMN reacts TEXT');
            db.exec('ALTER TABLE messages ADD COLUMN created_at INTEGER DEFAULT 0');
            db.exec('ALTER TABLE messages ADD COLUMN edited_at INTEGER');
            db.exec('CREATE TABLE IF NOT EXISTS seen_markers (user_id TEXT NOT NULL, room_id TEXT NOT NULL, idx INTEGER NOT NULL, PRIMARY KEY (user_id, room_id))');

            const rows = db.prepare<object, sqlite_message>(
                'SELECT idx, roomid, text, url, userid, username, type, tags, img, attachment, reply, reacts FROM messages',
            ).all({});
            const update_stmt = db.prepare<{
                roomid: string;
                idx: number;
                url: string;
                attachment: string;
                reply: string;
                reacts: string;
                img: string;
            }, void>(
                'UPDATE messages SET url = @url, attachment = @attachment, reply = @reply, reacts = @reacts, img = @img WHERE roomid = @roomid AND idx = @idx',
            );

            for (const row of rows) {
                const legacy_url = row.url && row.url.length > 0 ? JSON.stringify([row.url]) : '[]';
                const has_user = row.userid !== null && row.userid.length > 0;
                const legacy_img = row.img ?? '';
                const attachments = has_user && legacy_img.length > 0
                    ? JSON.stringify([legacy_img])
                    : '[]';

                update_stmt.run({
                    roomid: row.roomid,
                    idx: row.idx,
                    url: legacy_url,
                    attachment: attachments,
                    reply: '[]',
                    reacts: '{}',
                    img: has_user ? '' : legacy_img,
                });
            }
        },
    },
];


function run_sqlite_migrations(db: Database) {
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)');
    const row = db.prepare<object, { current: number }>('SELECT COALESCE(MAX(version), 0) AS current FROM schema_migrations').get({});
    const current = row ? row.current : 0;
    const insert_version = db.prepare<{ version: number; applied_at: number }, void>(
        'INSERT INTO schema_migrations (version, applied_at) VALUES (@version, @applied_at)',
    );
    for (const migration of sqlite_migrations) {
        if (migration.version > current) {
            db.transaction(() => {
                migration.up(db);
                insert_version.run({ version: migration.version, applied_at: Date.now() });
            })();
        }
    }
}

export async function sqlitestorage(file_name: string) {
    const db = Sqlite(file_name);
    run_sqlite_migrations(db);
    const stmt_get_rooms_by_id: Sqlite.Statement<{ id: string }, sqlite_room> = db.prepare(
        'SELECT name, type, id, position, owner, members FROM room WHERE id = @id',
    );
    const stmt_get_account_by_login: Sqlite.Statement<{ email: string }, sqlite_user> = db.prepare(
        'SELECT id, name, email, passwordhash, avatar, groupid, hidden, two_factor_secret, public_seen FROM user WHERE email = @email',
    );
    const stmt_get_account_by_id: Sqlite.Statement<{ id: string }, sqlite_user> = db.prepare(
        'SELECT id, name, email, passwordhash, avatar, groupid, hidden, two_factor_secret, public_seen FROM user WHERE id = @id',
    );
    const stmt_get_all_rooms: Sqlite.Statement<object, sqlite_room> = db.prepare(
        'SELECT id, name, type, position, owner, members FROM room',
    );
    const stmt_get_all_accounts: Sqlite.Statement<object, sqlite_user> = db.prepare(
        'SELECT id, name, email, passwordhash, avatar, groupid, hidden, two_factor_secret, public_seen FROM user',
    );
    const stmt_get_device_trust: Sqlite.Statement<{ conn_uuid: string }, sqlite_device_trust> = db.prepare(
        'SELECT conn_uuid, user_id, device_os, device_client, device_type, trusted_at, last_seen, last_full_2fa_at FROM device_trust WHERE conn_uuid = @conn_uuid',
    );
    const stmt_get_devices_for_user: Sqlite.Statement<{ user_id: string }, sqlite_device_trust> = db.prepare(
        'SELECT conn_uuid, user_id, device_os, device_client, device_type, trusted_at, last_seen, last_full_2fa_at FROM device_trust WHERE user_id = @user_id',
    );
    const stmt_update_device_trust: Sqlite.Statement<sqlite_device_trust, void> = db.prepare(
        'INSERT INTO device_trust (conn_uuid, user_id, device_os, device_client, device_type, trusted_at, last_seen, last_full_2fa_at) VALUES (@conn_uuid, @user_id, @device_os, @device_client, @device_type, @trusted_at, @last_seen, @last_full_2fa_at) ON CONFLICT(conn_uuid) DO UPDATE SET user_id = @user_id, device_os = @device_os, device_client = @device_client, device_type = @device_type, trusted_at = @trusted_at, last_seen = @last_seen, last_full_2fa_at = @last_full_2fa_at',
    );
    const stmt_remove_device_trust: Sqlite.Statement<{ conn_uuid: string }, void> = db.prepare(
        'DELETE FROM device_trust WHERE conn_uuid = @conn_uuid',
    );
    const stmt_remove_devices_for_user: Sqlite.Statement<{ user_id: string }, void> = db.prepare(
        'DELETE FROM device_trust WHERE user_id = @user_id',
    );
    const stmt_create_account: Sqlite.Statement<sqlite_user, void> = db.prepare(
        'INSERT INTO user (id, name, email, passwordhash, avatar, groupid, hidden, two_factor_secret, public_seen) VALUES (@id, @name, @email, @passwordhash, @avatar, @groupid, @hidden, @two_factor_secret, @public_seen)',
    );
    const stmt_create_room: Sqlite.Statement<sqlite_room, void> = db.prepare(
        'INSERT INTO room (id, name, type, position, owner, members) VALUES (@id, @name, @type, @position, @owner, @members)',
    );
    const stmt_update_account: Sqlite.Statement<sqlite_user, void> = db.prepare(
        'UPDATE user SET name = @name, avatar = @avatar, groupid = @groupid, hidden = @hidden, passwordhash = @passwordhash, two_factor_secret = @two_factor_secret, public_seen = @public_seen WHERE id = @id',
    );
    const stmt_remove_account: Sqlite.Statement<{ id: string }, void> = db.prepare(
        'DELETE FROM user WHERE id = @id',
    );
    const stmt_update_room: Sqlite.Statement<sqlite_room, void> = db.prepare(
        'UPDATE room SET name = @name, type = @type, position = @position, owner = @owner, members = @members WHERE id = @id',
    );

    const stmt_remove_room: Sqlite.Statement<{ id: string }, void> = db.prepare('DELETE FROM room where id = @id');
    const stmt_get_text_for_room: Sqlite.Statement<{ roomid: string, lower: number, upper: number }, sqlite_message> = db.prepare(
        'SELECT idx, roomid, text, url, userid, username, type, tags, img, attachment, reply, reacts, created_at, edited_at FROM messages WHERE roomid = @roomid AND idx BETWEEN @lower AND @upper ORDER BY idx ASC LIMIT 5',
    );
    const stmt_get_text_room_next_segment: Sqlite.Statement<{ roomid: string }, { count: number }> = db.prepare(
        'SELECT MAX(idx) AS `count`  FROM messages WHERE roomid = @roomid',
    );
    const stmt_add_new_message: Sqlite.Statement<sqlite_message, void> = db.prepare(
        'INSERT INTO messages (idx, roomid, text, url, userid, username, type, tags, img, attachment, reply, reacts, created_at, edited_at) VALUES (@idx, @roomid, @text, @url, @userid, @username, @type, @tags, @img, @attachment, @reply, @reacts, @created_at, @edited_at)',
    );
    const stmt_update_message: Sqlite.Statement<sqlite_message, void> = db.prepare(
        'UPDATE messages SET text = @text, url = @url, type = @type, img = @img, userid = @userid, username = @username, tags = @tags, attachment = @attachment, reply = @reply, reacts = @reacts, created_at = @created_at, edited_at = @edited_at WHERE roomid = @roomid and idx = @idx',
    );

    const stmt_get_seen_markers_for_user: Sqlite.Statement<{ user_id: string }, SeenMarkerStorage> = db.prepare(
        'SELECT user_id, room_id, idx FROM seen_markers WHERE user_id = @user_id',
    );
    const stmt_get_all_seen_markers: Sqlite.Statement<object, SeenMarkerStorage> = db.prepare(
        'SELECT user_id, room_id, idx FROM seen_markers',
    );
    const stmt_set_seen_marker: Sqlite.Statement<SeenMarkerStorage, void> = db.prepare(
        'INSERT INTO seen_markers (user_id, room_id, idx) VALUES (@user_id, @room_id, @idx) ON CONFLICT(user_id, room_id) DO UPDATE SET idx = MAX(seen_markers.idx, @idx)',
    );
    const stmt_get_group_permission: Sqlite.Statement<{ groupid: string, perm: string }, { groupid: string, perm: string }> = db.prepare(
        'SELECT perm, groupid FROM permission WHERE groupid = @groupid AND perm = @perm',
    );
    const stmt_get_group_permission_list: Sqlite.Statement<{ groupid: string }, { perm: string }> = db.prepare(
        'SELECT perm FROM permission WHERE groupid = @groupid',
    );
    const stmt_add_group_permission: Sqlite.Statement<{ perm: string, groupid: string }, void> = db.prepare(
        'INSERT INTO permission (perm, groupid) VALUES (@perm, @groupid)',
    );
    const stmt_remove_group_permission: Sqlite.Statement<{ groupid: string, perm: string }, void> = db.prepare(
        'DELETE FROM permission WHERE groupid = @groupid AND perm = @perm',
    );
    const stmt_set_account_group: Sqlite.Statement<{ groupid: string, id: string }, void> = db.prepare(
        'UPDATE user SET groupid = @groupid WHERE id = @id ',
    );
    const stmt_get_groups: Sqlite.Statement<object, { groupid: string }> = db.prepare(
        'SELECT DISTINCT groupid FROM permission',
    );
    const stmt_generate_signup: Sqlite.Statement<{ groupid: string, id: string }, void> = db.prepare(
        'INSERT INTO signup (groupid, id) VALUES (@groupid, @id)',
    );
    const stmt_get_signup: Sqlite.Statement<{ id: string }, { groupid: string, id: string }> = db.prepare(
        'SELECT groupid,id FROM signup WHERE id = @id',
    );
    const stmt_remove_signup: Sqlite.Statement<{ id: string }, void> = db.prepare(
        'DELETE FROM signup WHERE id = @id',
    );
    const stmt_get_plugin_data: Sqlite.Statement<{ plugin_name: string }, { key: string, value: string }> = db.prepare(
        'SELECT key, value FROM plugin WHERE plugin_name = @plugin_name',
    );
    const stmt_get_plugin_data_key: Sqlite.Statement<{ plugin_name: string, key: string }, { value: string }> = db.prepare(
        'SELECT value FROM plugin WHERE plugin_name = @plugin_name AND key = @key',
    );
    const stmt_set_plugin_data_key: Sqlite.Statement<{ plugin_name: string, key: string, value: string }, void> = db.prepare(
        'INSERT INTO plugin (plugin_name, key, value) VALUES (@plugin_name, @key, @value) ON CONFLICT(plugin_name,key) DO UPDATE SET value = @value',
    );
    const stmt_delete_plugin_data: Sqlite.Statement<{ plugin_name: string }, void> = db.prepare(
        'DELETE FROM plugin where plugin_name = @plugin_name',
    );
    const stmt_delete_plugin_data_key: Sqlite.Statement<{ plugin_name: string, key: string }, void> = db.prepare(
        'DELETE FROM plugin WHERE plugin_name = @plugin_name AND key = @key',
    );
    const stmt_get_message: Sqlite.Statement<{ roomid: string, idx: number }, sqlite_message> = db.prepare(
        'SELECT idx, roomid, text, url, userid, username, type, tags, img, attachment, reply, reacts, created_at, edited_at from messages WHERE roomid = @roomid and idx = @idx',
    );

    const storage: SqliteStorageInterface = {
        db,
        file_name,

        getRoomByID: async function (roomid: string) {
            const room = stmt_get_rooms_by_id.get({ id: roomid });
            if (!room) {
                return null;
            }
            return sqlroom_to_room(room);
        },


        getAccountByLogin: async function (email, _password) {
            const raw_user = stmt_get_account_by_login.get({ email });
            if (!raw_user) {
                return null;
            }
            return sqluser_to_user(raw_user);
        },

        getAccountByID: async function (userid) {
            const raw_user = stmt_get_account_by_id.get({ id: userid });
            if (!raw_user) {
                return null;
            }

            return sqluser_to_user(raw_user);
        },

        getAllRooms: async function () {
            const value = stmt_get_all_rooms.all([]);
            if (!value) {
                throw new Error("Invalid Data");
            }
            return value.map(sqlroom_to_room);
        },

        getAllAccounts: async function () {

            const users = stmt_get_all_accounts.all({});
            if (!users) {
                throw new Error("Invalid Storage");
            }
            return users.map((user) => {
                return sqluser_to_user(user);
            });
        },


        createAccount: async function (details: AccountStorage, _password: string) {
            stmt_create_account.run(user_to_sqluser(details));
        },

        createRoom: async function (details) {
            stmt_create_room.run(room_to_sqlroom(details));
        },

        updateAccount: async function (details) {
            stmt_update_account.run(user_to_sqluser(details));
        },

        updateRoom: async function (details) {
            stmt_update_room.run(room_to_sqlroom(details));
        },

        removeAccount: async function (userid) {
            stmt_remove_account.run({ id: userid });
            stmt_remove_devices_for_user.run({ user_id: userid });
        },

        getDeviceTrust: async function (conn_uuid) {
            const row = stmt_get_device_trust.get({ conn_uuid });
            return row ? sqldevice_to_device(row) : null;
        },

        getDevicesForUser: async function (user_id) {
            return stmt_get_devices_for_user.all({ user_id }).map(sqldevice_to_device);
        },

        updateDeviceTrust: async function (record) {
            stmt_update_device_trust.run(device_to_sqldevice(record));
        },

        removeDeviceTrust: async function (conn_uuid) {
            stmt_remove_device_trust.run({ conn_uuid });
        },

        getSeenMarkersForUser: async function (user_id) {
            return stmt_get_seen_markers_for_user.all({ user_id });
        },

        getAllSeenMarkers: async function () {
            return stmt_get_all_seen_markers.all({});
        },

        setSeenMarker: async function (user_id, room_id, idx) {
            stmt_set_seen_marker.run({ user_id, room_id, idx });
        },

        removeSeenMarkersForUser: async function (user_id) {
            db.prepare('DELETE FROM seen_markers WHERE user_id = @user_id').run({ user_id });
        },

        removeSeenMarkersForRoom: async function (room_id) {
            db.prepare('DELETE FROM seen_markers WHERE room_id = @room_id').run({ room_id });
        },


        removeRoom: async function (roomid) {
            stmt_remove_room.run({ id: roomid });
        },

        getTextForRoom: async function (uuid, segment) {
            const start = segment * 5;
            const end = (segment + 1) * 5 - 1;
            const a = stmt_get_text_for_room.all({ roomid: uuid, lower: start, upper: end })
                .map((message) => {
                    return sqlmessage_to_message(message);
                });
            if (!a) {
                throw new Error("Invalid Data")
            }
            return a;
        },

        getTextRoomNewestSegment: async function (_uuid) {
            throw new Error("unimplemented");
        },

        addNewMessage: async function (message) {
            stmt_add_new_message.run(message_to_sqlmessage(message));
        },

        getLastMessageIdx: async function (roomid) {
            const ret = stmt_get_text_room_next_segment.get({ roomid });
            if (!ret) {
                throw new Error('Unknown last message');
            }
            return ret['count'];
        },

        updateMessage: async function (contents) {
            stmt_update_message.run(message_to_sqlmessage(contents));
        },

        removeMessage: async function (_roomid, _messageid) {
            throw new Error("unimplemented");
        },

        getMessage: async function (roomid, messageid) {
            const a = stmt_get_message.get({ roomid, idx: messageid });
            if (a) {
                return sqlmessage_to_message(a);
            }
            return null;
        },

        getAccountPermission: async function (_userid, _permission) {
            throw new Error("unimplemented");
        },

        getGroupPermission: async function (groupid, perm) {
            const a = stmt_get_group_permission.all({ groupid, perm });
            if (!a) {
                return false;
            }
            return a.length > 0;
        },

        getGroupPermissionList: async function (groupid) {
            const list: string[] = [];
            const in_list =
                stmt_get_group_permission_list.all({ groupid });
            if (!in_list) {
                throw new Error('Undefined permission list from Sqlite');
            }

            for (const perm of in_list) {
                if (!('perm' in perm)) {
                    throw new Error('Unknown permission value from Sqlite');
                }
                list.push(perm.perm);
            }
            return list;
        },

        addGroupPermission: async function (groupid, perm) {
            stmt_add_group_permission.run({ perm, groupid });

        },

        removeGroupPermission: async function (groupid, perm) {
            stmt_remove_group_permission.run({ groupid, perm });
        },

        setAccountGroup: async function (userid, groupid) {
            stmt_set_account_group.run({ groupid, id: userid });
        },

        createGroup: async function (_groupname) {
            // NOOP
        },

        removeGroup: async function (groupname) {
            const list = await this.getGroupPermissionList(groupname);
            for (const perm of list) {
                await this.removeGroupPermission(groupname, perm);
            }
        },

        setAccountPassword: async function (_userid, _password) {
            throw new Error("unimplemented");
        },

        getGroups: async function () {
            const list: string[] = [];
            const ret = stmt_get_groups.all({});
            if (!ret) {
                throw new Error("Invalid Data")
            }
            for (const group of ret) {
                list.push(group.groupid);
            }
            return list;
        },

        generateSignUp: async function (groupid, uuid) {
            stmt_generate_signup.run({ groupid, id: uuid });
        },

        expendSignUp: async function (uuid) {

            const g = stmt_get_signup.get({ id: uuid });
            if (g) {
                stmt_remove_signup.run({ id: uuid });
                return g.groupid;
            }
            return null;
        },

        setPluginData: async function (plugin_name, key, value) {
            stmt_set_plugin_data_key.run({ plugin_name, key, value });
        },

        getPluginData: async function (plugin_name, key) {

            const data = stmt_get_plugin_data_key.get({ plugin_name, key });
            if (!data) {
                return null;
            }
            return data['value'];
        },

        getAllPluginData: async function (plugin_name) {
            const data = stmt_get_plugin_data.all({ plugin_name });
            if (!data) {
                throw new Error("Invalid Data");
            }
            const mixed_data: pluginData = {};
            for (const datum of data) {
                mixed_data[datum.key] = datum.value;
            }
            return mixed_data;
        },

        deletePluginData: async function (plugin_name, key) {
            stmt_delete_plugin_data_key.run({ plugin_name, key });
        },

        deleteAllPluginData: async function (plugin_name) {
            stmt_delete_plugin_data.run({ plugin_name });
        },

        exit: async function () {
            this.db.close();
        },
    }
    return storage;
};
export default sqlitestorage;
