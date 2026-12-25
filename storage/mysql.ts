/* Allow type assertions as Guard must catch runtime discrepancies */
/* eslint-disable @typescript-eslint/consistent-type-assertions */
/* eslint-disable @typescript-eslint/require-await */
import mysql, { Connection, type RowDataPacket } from 'mysql2/promise';
import {
    type pluginData,
    type AccountStorage,
    type RoomStorage,
    type DeviceTrustStorage,
    type StoredMessage,
} from './types.ts';
import { type BackendStorageInterface } from './interface.ts';
import { type v0_shared_device_type } from '../protocol/iface/v0/shared.iface.ts';
import {
    parse_string_list,
    parse_replies,
    parse_reacts,
} from './parse.ts';

type sql_message = {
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
};


type sql_room = {
    name: string,
    type: string,
    id: string,
    position: number,
    owner: string | null,
    members: string | null,
}

type sql_user = {
    id: string,
    name: string,
    email: string,
    passwordhash: string,
    avatar: string | null,
    groupid: string,
    hidden: number,
    two_factor_secret: string | null,
    public_seen: number | null,
};

type sql_device_trust = {
    conn_uuid: string,
    user_id: string,
    device_os: string,
    device_client: string,
    device_type: string,
    trusted_at: number,
    last_seen: number,
    last_full_2fa_at: number,
};

function sqluser_to_user(in_user: sql_user) {
    const account: AccountStorage = {
        id: in_user.id,
        name: in_user.name,
        password_hash: in_user.passwordhash,
        email: in_user.email,
        group: in_user.groupid,
        avatar: (in_user.avatar && in_user.avatar.length > 0) ? in_user.avatar : undefined,
        hidden: in_user.hidden == 1 ? true : false,
        two_factor_secret: (in_user.two_factor_secret && in_user.two_factor_secret.length > 0) ? in_user.two_factor_secret : undefined,
        public_seen: in_user.public_seen === null ? true : Number(in_user.public_seen) === 1,
    };
    return account;
}

function user_to_sqluser(in_user: AccountStorage) {
    const account: sql_user = {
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


function sqldevice_to_device(row: sql_device_trust): DeviceTrustStorage {
    return {
        conn_uuid: row.conn_uuid,
        user_id: row.user_id,
        device: {
            os: row.device_os,
            client: row.device_client,
            type: row.device_type as v0_shared_device_type,
        },
        trusted_at: Number(row.trusted_at),
        last_seen: Number(row.last_seen),
        last_full_2fa_at: Number(row.last_full_2fa_at),
    };
}

function device_to_sqldevice(rec: DeviceTrustStorage): sql_device_trust {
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

function sqlmessage_to_message(in_message: sql_message): StoredMessage {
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

function message_to_sqlmessage(in_message: StoredMessage): sql_message {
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

function room_to_sqlroom(in_room: RoomStorage) {
    const out_room: sql_room = {
        name: in_room.name,
        type: in_room.type,
        id: in_room.id,
        position: in_room.position,
        owner: in_room.owner ?? null,
        members: JSON.stringify(in_room.members ?? []),
    };
    return out_room;
}

function sqlroom_to_room(in_room: sql_room) {
    const out_room: RoomStorage = {
        id: in_room.id,
        name: in_room.name,
        type: in_room.type,
        position: in_room.position,
        owner: in_room.owner && in_room.owner.length > 0 ? in_room.owner : undefined,
        members: in_room.members ? parse_string_list(in_room.members) : [],
    };
    return out_room;
}

export async function mysqlstorage(user: string, password: string, database: string, host: string, wipe: boolean) {
    const cred = {
        host,
        user,
        password,
    };
    const conn = await mysql.createConnection(cred);
    conn.config.namedPlaceholders = true;

    const mysql_migrations: Array<{ version: number; up: (c: Connection) => Promise<void> }> = [
        {
            version: 1,
            up: async (c) => {
                await c.execute('CREATE TABLE IF NOT EXISTS user (id UUID NOT NULL UNIQUE, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, passwordhash TEXT NOT NULL, avatar TEXT, groupid TEXT NOT NULL, hidden BOOL NOT NULL)');
                await c.execute('CREATE TABLE IF NOT EXISTS messages (idx INTEGER NOT NULL, roomid UUID NOT NULL, text TEXT, url TEXT, userid UUID, username TEXT, type TEXT, tags TEXT, img TEXT)');
                await c.execute('CREATE TABLE IF NOT EXISTS room (id UUID NOT NULL UNIQUE, name TEXT NOT NULL, type TEXT NOT NULL, position INT NOT NULL)');
                await c.execute('CREATE TABLE IF NOT EXISTS permission (perm TEXT NOT NULL, groupid TEXT NOT NULL)');
                await c.execute('CREATE TABLE IF NOT EXISTS signup (groupid TEXT NOT NULL, id TEXT NOT NULL UNIQUE)');
                await c.execute('CREATE TABLE IF NOT EXISTS plugin (plugin_name VARCHAR(255) NOT NULL, keyName VARCHAR(255) NOT NULL, value MEDIUMTEXT NOT NULL, PRIMARY KEY (plugin_name, keyName))');
            },
        },
        {
            version: 2,
            up: async (c) => {
                await c.execute('ALTER TABLE user ADD COLUMN two_factor_secret TEXT');
                await c.execute('CREATE TABLE IF NOT EXISTS device_trust (conn_uuid VARCHAR(64) PRIMARY KEY, user_id UUID NOT NULL, device_os TEXT NOT NULL, device_client TEXT NOT NULL, device_type VARCHAR(32) NOT NULL, trusted_at BIGINT NOT NULL, last_seen BIGINT NOT NULL, last_full_2fa_at BIGINT NOT NULL)');
            },
        },
        {
            version: 3,
            up: async (c) => {
                await c.execute('ALTER TABLE user ADD COLUMN public_seen BOOL DEFAULT TRUE');
                await c.execute('ALTER TABLE room ADD COLUMN owner UUID');
                await c.execute('ALTER TABLE room ADD COLUMN members MEDIUMTEXT');
                await c.execute('ALTER TABLE messages ADD COLUMN attachment MEDIUMTEXT');
                await c.execute('ALTER TABLE messages ADD COLUMN reply MEDIUMTEXT');
                await c.execute('ALTER TABLE messages ADD COLUMN reacts MEDIUMTEXT');
                await c.execute('ALTER TABLE messages ADD COLUMN created_at BIGINT DEFAULT 0');
                await c.execute('ALTER TABLE messages ADD COLUMN edited_at BIGINT');
                await c.execute('CREATE TABLE IF NOT EXISTS seen_markers (user_id UUID NOT NULL, room_id UUID NOT NULL, idx INT NOT NULL, PRIMARY KEY (user_id, room_id))');

                const [msg_rows] = await c.execute<RowDataPacket[]>(
                    'SELECT idx, roomid, url, userid, img FROM messages',
                );
                for (const raw_row of msg_rows) {
                    const row = raw_row as sql_message;
                    const legacy_url = row.url && row.url.length > 0 ? JSON.stringify([row.url]) : '[]';
                    const has_user = row.userid !== null && row.userid.length > 0;
                    const legacy_img = row.img ?? '';
                    const attachments = has_user && legacy_img.length > 0
                        ? JSON.stringify([legacy_img])
                        : '[]';

                    await c.execute(
                        'UPDATE messages SET url = :url, attachment = :attachment, reply = :reply, reacts = :reacts, img = :img WHERE roomid = :roomid AND idx = :idx',
                        {
                            roomid: row.roomid,
                            idx: row.idx,
                            url: legacy_url,
                            attachment: attachments,
                            reply: '[]',
                            reacts: '{}',
                            img: has_user ? '' : legacy_img,
                        },
                    );
                }
            },
        },
    ];
    async function run_mysql_migrations() {
        if (wipe) {
            await conn.execute("DROP DATABASE IF EXISTS " + database);
        }
        console.log("Creating Database : " + database);
        await conn.execute("CREATE DATABASE IF NOT EXISTS " + database);
        await conn.execute("USE " + database);
        await conn.execute('CREATE TABLE IF NOT EXISTS schema_migrations (version INT PRIMARY KEY, applied_at BIGINT NOT NULL)');
        const [rows] = await conn.execute<RowDataPacket[]>('SELECT COALESCE(MAX(version), 0) AS current FROM schema_migrations');
        const current = rows.length > 0 ? Number(rows[0]['current']) : 0;
        for (const migration of mysql_migrations) {
            if (migration.version > current) {
                await migration.up(conn);
                await conn.execute(
                    'INSERT INTO schema_migrations (version, applied_at) VALUES (:version, :applied_at)',
                    { version: migration.version, applied_at: Date.now() },
                );
            }
        }
    }
    await run_mysql_migrations();
    const storage: BackendStorageInterface = {
        getRoomByID: async function (id: string) {
            const [rows] = await conn.execute<RowDataPacket[]>(
                'SELECT * FROM room WHERE id = :id',
                { id }
            );
            if (rows.length == 1) {
                return sqlroom_to_room(rows[0] as sql_room);
            }
            return null;
        },

        getAccountByLogin: async function (email: string, _password: string) {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT * FROM user WHERE email = :email', { email })
            if (rows.length == 1) {
                return sqluser_to_user(rows[0] as sql_user);
            }
            return null;
        },

        getAccountByID: async function (id: string) {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT * FROM user WHERE id = :id', { id });
            if (rows.length == 1) {
                return sqluser_to_user(rows[0] as sql_user);
            }
            return null;
        },

        getAllRooms: async function () {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT * FROM room');
            console.log(rows);
            return rows.map((room) => {
                return sqlroom_to_room(room as sql_room)
            });
        },

        getAllAccounts: async function () {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT * FROM user');
            return rows.map((user) => {
                return sqluser_to_user(user as sql_user)
            });
        },

        createAccount: async function (details: AccountStorage, _password: string) {
            await conn.execute('INSERT INTO user' +
                '( id,  name,  email,  passwordhash,  avatar,  groupid,  hidden,  two_factor_secret,  public_seen) VALUES' +
                '(:id, :name ,:email, :passwordhash, :avatar, :groupid, :hidden, :two_factor_secret, :public_seen)',
                user_to_sqluser(details)
            );
        },

        createRoom: async function (details: RoomStorage) {
            await conn.execute('INSERT INTO room (id, name, type, position, owner, members) VALUES (:id, :name, :type, :position, :owner, :members)', room_to_sqlroom(details));
        },

        updateAccount: async function (details: AccountStorage) {
            await conn.execute('UPDATE user SET name = :name, avatar = :avatar, groupid = :groupid, passwordhash = :passwordhash, hidden = :hidden, two_factor_secret = :two_factor_secret, public_seen = :public_seen WHERE id = :id ', user_to_sqluser(details));
        },

        updateRoom: async function (details: RoomStorage) {
            await conn.execute('UPDATE room SET name = :name, type = :type, position = :position, owner = :owner, members = :members WHERE id = :id', room_to_sqlroom(details));
        },
        removeAccount: async function (id: string) {
            await conn.execute('DELETE FROM user WHERE id = :id', { id });
            await conn.execute('DELETE FROM device_trust WHERE user_id = :id', { id });
        },

        getDeviceTrust: async function (conn_uuid: string) {
            const [rows] = await conn.execute<RowDataPacket[]>(
                'SELECT * FROM device_trust WHERE conn_uuid = :conn_uuid',
                { conn_uuid },
            );
            return rows.length === 1 ? sqldevice_to_device(rows[0] as sql_device_trust) : null;
        },

        getDevicesForUser: async function (user_id: string) {
            const [rows] = await conn.execute<RowDataPacket[]>(
                'SELECT * FROM device_trust WHERE user_id = :user_id',
                { user_id },
            );
            return rows.map((row) => sqldevice_to_device(row as sql_device_trust));
        },

        updateDeviceTrust: async function (record: DeviceTrustStorage) {
            await conn.execute(
                'REPLACE INTO device_trust (conn_uuid, user_id, device_os, device_client, device_type, trusted_at, last_seen, last_full_2fa_at) VALUES (:conn_uuid, :user_id, :device_os, :device_client, :device_type, :trusted_at, :last_seen, :last_full_2fa_at)',
                device_to_sqldevice(record),
            );
        },

        removeDeviceTrust: async function (conn_uuid: string) {
            await conn.execute('DELETE FROM device_trust WHERE conn_uuid = :conn_uuid', { conn_uuid });
        },

        getSeenMarkersForUser: async function (user_id: string) {
            const [rows] = await conn.execute<RowDataPacket[]>(
                'SELECT user_id, room_id, idx FROM seen_markers WHERE user_id = :user_id',
                { user_id },
            );
            return rows.map((row) => ({
                user_id: row.user_id as string,
                room_id: row.room_id as string,
                idx: Number(row.idx),
            }));
        },

        getAllSeenMarkers: async function () {
            const [rows] = await conn.execute<RowDataPacket[]>(
                'SELECT user_id, room_id, idx FROM seen_markers',
            );
            return rows.map((row) => ({
                user_id: row.user_id as string,
                room_id: row.room_id as string,
                idx: Number(row.idx),
            }));
        },

        setSeenMarker: async function (user_id: string, room_id: string, idx: number) {
            await conn.execute(
                'INSERT INTO seen_markers (user_id, room_id, idx) VALUES (:user_id, :room_id, :idx) ON DUPLICATE KEY UPDATE idx = :idx',
                { user_id, room_id, idx },
            );
        },

        removeSeenMarkersForUser: async function (user_id: string) {
            await conn.execute('DELETE FROM seen_markers WHERE user_id = :user_id', { user_id });
        },

        removeSeenMarkersForRoom: async function (room_id: string) {
            await conn.execute('DELETE FROM seen_markers WHERE room_id = :room_id', { room_id });
        },

        removeRoom: async function (id: string) {
            await conn.execute('DELETE FROM room where id = :id', { id });
        },

        getTextForRoom: async function (id: string, segment: number) {
            const start = segment * 5;
            const end = (segment + 1) * 5 - 1;
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT * FROM messages WHERE roomid = :id AND idx BETWEEN :start AND :end ORDER BY idx ASC LIMIT 5', { id, start, end })
            return rows.map((message) => {
                return sqlmessage_to_message(message as sql_message);
            })
        },

        getTextRoomNewestSegment: async function (_id: string) {
            throw new Error("unimplemented");
        },

        addNewMessage: async function (message: StoredMessage) {
            await conn.execute(
                'INSERT INTO messages (idx, roomid, text, url, userid, username, type, tags, img, attachment, reply, reacts, created_at, edited_at) VALUES (:idx, :roomid, :text, :url, :userid, :username, :type, :tags, :img, :attachment, :reply, :reacts, :created_at, :edited_at)',
                message_to_sqlmessage(message),
            );
        },

        getLastMessageIdx: async function (id) {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT MAX(idx) AS `count`  FROM messages WHERE roomid = :id', { id })
            if (rows.length == 1) {
                return rows[0]['count'] as number;
            }
            throw new Error("Invalid Data");
        },

        updateMessage: async function (contents: StoredMessage) {
            await conn.execute(
                'UPDATE messages SET text=:text, url=:url, type=:type, img=:img, userid=:userid, username=:username, tags=:tags, attachment=:attachment, reply=:reply, reacts=:reacts, created_at=:created_at, edited_at=:edited_at WHERE roomid = :roomid and idx = :idx',
                message_to_sqlmessage(contents),
            );
        },

        removeMessage: async function (_roomid: string, _messageid: number) {
            throw new Error("unimplemented");
        },

        getMessage: async function (id: string, idx: number) {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT * FROM messages WHERE roomid = :id AND idx = :idx', { id, idx });
            if (rows.length == 1) {
                return sqlmessage_to_message(rows[0] as sql_message);
            }
            return null;
        },

        getAccountPermission: async function (_id: string, _perm: string) {
            throw new Error("unimplemented");
        },

        getGroupPermission: async function (group: string, perm: string) {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT perm FROM permission WHERE groupid = :group AND perm = :perm', { group, perm });
            if (rows.length == 1) {
                return true;
            }
            return false;
        },

        getGroupPermissionList: async function (group: string) {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT perm FROM permission WHERE groupid = :group', { group });
            console.log(rows);
            return rows.map((row) => { return row.perm as string });
        },

        addGroupPermission: async function (group: string, perm: string) {
            await conn.execute('INSERT INTO permission (perm, groupid) VALUES (:perm, :group)', { group, perm });
        },

        removeGroupPermission: async function (group: string, perm: string) {
            await conn.execute('DELETE FROM permission WHERE groupid = :group AND perm = :perm', { group, perm });
        },

        removeGroup: async function (group: string) {
            const list = await this.getGroupPermissionList(group);
            for (const perm of list) {
                await this.removeGroupPermission(group, perm);
            }
        },

        createGroup: async function (_group: string) {
            // Noop

        },

        setAccountGroup: async function (id: string, group: string) {
            await conn.execute('UPDATE user SET groupid = :group WHERE id = :id', { id, group });
        },

        getGroups: async function () {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT DISTINCT groupid FROM permission');
            return rows.map((row) => { return row.groupid as string });
        },

        generateSignUp: async function (group: string, id: string) {
            await conn.execute('INSERT INTO signup (groupid, id) VALUES (:group, :id)', { group, id });
        },

        expendSignUp: async function (id: string) {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT groupid,id FROM signup WHERE id = :id', { id });
            if (rows.length == 1) {
                await conn.execute('DELETE FROM signup WHERE id = :id', { id });
                return rows[0]['groupid'] as string;
            }
            return null;
        },

        setAccountPassword: async function (_id: string, _password: string) {
            throw new Error("Not implemented");
        },

        setPluginData: async function (plugin_name: string, key: string, value: string) {
            await conn.execute('REPLACE INTO plugin (plugin_name, keyName, value) VALUES (:plugin_name, :key, :value)', { plugin_name, key, value });
        },

        getPluginData: async function (plugin_name: string, key: string) {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT value FROM plugin WHERE plugin_name = :plugin_name AND keyName = :key', { plugin_name, key });
            if (rows.length == 1) {
                return rows[0]['value'] as string;
            }
            return null;
        },

        getAllPluginData: async function (plugin_name: string) {
            const [rows] = await conn.execute<RowDataPacket[]>('SELECT keyName, value FROM plugin WHERE plugin_name = :plugin_name', { plugin_name });
            const ret: pluginData = {}
            for (const row of rows) {
                const key = row.keyName as string;
                ret[key] = row.value as string;
            }
            return ret;
        },

        deletePluginData: async function (plugin_name: string, key: string) {
            await conn.execute('DELETE FROM plugin WHERE plugin_name = :plugin_name AND keyName = :key', { plugin_name, key });
        },


        deleteAllPluginData: async function (plugin_name: string) {
            await conn.execute('DELETE FROM plugin where plugin_name = :plugin_name', { plugin_name });
        },

        exit: async function () { conn.destroy() },


    }
    return storage;
}

export default mysqlstorage;
