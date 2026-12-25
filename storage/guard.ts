import {
    type pluginData,
    type RoomStorage,
    type AccountStorage,
    type string_list,
    type bool,
    type idx,
    type str,
    type DeviceTrustStorage,
    type SeenMarkerStorage,
} from './types.ts';
import {
    type BackendStorageInterface,
    type StorageInterface,
} from './interface.ts';
import { createCheckers } from 'ts-interface-checker';
import types_iface from './types-ti.ts';
import {
    type v1_shared_message_real,
    type v1_shared_upload,
} from '../protocol/iface/v1/shared.iface.ts';
import types_v0_shared from '../protocol/iface/v0/shared.iface-ti.ts';
import types_v1_shared from '../protocol/iface/v1/shared.iface-ti.ts';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { type config } from '../types.ts';
import { upload_manager } from '../handler/v1/upload_manager.ts';
import { type StoredMessage } from './types.ts';

const checker = createCheckers(types_iface, types_v0_shared, types_v1_shared);

function is_seen_marker_list(input: unknown[]): input is SeenMarkerStorage[] {
    for (const val of input) {
        checker.SeenMarkerStorage.check(val);
    }
    return true;
}

function is_message(input: unknown): input is v1_shared_message_real {
    checker.v1_shared_message_real.check(input);
    return true;
}

function is_message_list(input: unknown[]): input is v1_shared_message_real[] {
    for (const val of input) {
        checker.v1_shared_message_real.check(val);
    }
    return true;
}

function is_room(input: unknown): input is RoomStorage {
    checker.RoomStorage.check(input);
    return true;
}

function is_user(input: unknown): input is AccountStorage {
    checker.AccountStorage.check(input);
    return true;
}

function is_plugin_data(input: unknown): input is pluginData {
    checker.pluginData.check(input);
    return true;
}

function is_room_list(input: unknown[]): input is RoomStorage[] {
    for (const val of input) {
        checker.RoomStorage.check(val);
    }
    return true;
}

function is_user_list(input: unknown[]): input is AccountStorage[] {
    for (const val of input) {
        checker.AccountStorage.check(val);
    }
    return true;
}

function is_string_list(input: unknown): input is string_list {
    checker.string_list.check(input);
    return true;
}

function is_bool(input: unknown): input is bool {
    checker.bool.check(input);
    return true;
}

function is_idx(input: unknown): input is idx {
    checker.idx.check(input);
    return true;
}

function is_string(input: unknown): input is str {
    checker.str.check(input);
    return true;
}

function is_device_trust(input: unknown): input is DeviceTrustStorage {
    checker.DeviceTrustStorage.check(input);
    return true;
}

function is_device_trust_list(input: unknown[]): input is DeviceTrustStorage[] {
    for (const val of input) {
        checker.DeviceTrustStorage.check(val);
    }
    return true;
}

/**
 * A Sanity checking layer between storage and server.
 *
 * Saves writing (or typoing) the same checks for every storage medium
 */
export function create_storage_guard(
    inner: BackendStorageInterface,
    server_config: config,
): StorageInterface {

    function default_avatar(details: AccountStorage) {
        const fallback = server_config.gravatarfallback ? server_config.gravatarfallback : "monsterid";
        if (!details.avatar) {
            const gravatar_hash = crypto.createHash("sha256")
                .update(details.email.trim().toLowerCase())
                .digest('hex');
            const gravatarurl = "https://0.gravatar.com/avatar/" + gravatar_hash + "?s=128&d=" + fallback;
            details.avatar = gravatarurl;
        }
    }

    async function hydrate_stored_message(raw: StoredMessage): Promise<v1_shared_message_real> {
        const raw_paths = Array.isArray(raw.attachment) ? raw.attachment : [];
        const hydrated: v1_shared_upload[] = [];
        let pruned = false;

        for (const item of raw_paths) {
            const p =
                typeof item === 'string'
                    ? item
                    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                    : item && typeof item === 'object' && 'path' in item && typeof (item as { path: unknown }).path === 'string'
                        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                        ? (item as { path: string }).path
                        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                        : item && typeof item === 'object' && 'url' in item && typeof (item as { url: unknown }).url === 'string'
                            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                            ? (item as { url: string }).url
                            : '';
            if (!p) {
                pruned = true;
                continue;
            }
            const resolved = await upload_manager.hydrate(p);
            if (resolved === null) {
                pruned = true;
                continue;
            }
            hydrated.push(resolved);
        }

        const real: v1_shared_message_real = {
            ...raw,
            attachment: hydrated,
        };

        if (pruned) {
            await inner.updateMessage(to_stored_message(real));
        }

        return real;
    }

    function to_stored_message(msg: v1_shared_message_real): StoredMessage {
        return {
            ...msg,
            attachment: msg.attachment.map((att) => att.path),
        };
    }

    return {

        getRoomByID: async function (roomid) {
            if (roomid != null) {
                is_string(roomid);
            }
            const value = await inner.getRoomByID(roomid);
            if (value == null) { return null; }
            is_room(value);
            return value;
        },

        getAccountByLogin: async function (email, password) {
            is_string(email); // To do, email shape validate
            is_string(password);
            if (password.length < 10) {
                throw new Error("User password MUST be longer then 9 letters");
            }
            const value = await inner.getAccountByLogin(email, "");
            if (value == null) {
                return null;
            }
            is_user(value);
            /* Actual check that the login is valid. Saves doing it wrong in each storage */
            if (
                value.email == email &&
                bcrypt.compareSync(password, value.password_hash)
            ) {
                return value;
            }
            return null;
        },

        getAccountByID: async function (userid) {
            is_string(userid);
            const value = await inner.getAccountByID(userid);
            if (value == null) { return null; }
            is_user(value);
            return value;
        },

        getAllRooms: async function () {
            const value = await inner.getAllRooms();
            is_room_list(value);
            /* Sorting needs to be consistent */
            value.sort((a, b) => a.position - b.position);

            return value;
        },

        getAllAccounts: async function () {
            const value = await inner.getAllAccounts();
            is_user_list(value);
            return value;
        },

        createAccount: async function (details: AccountStorage, password: string) {
            is_user(details);
            is_string(password);
            if (password.length < 10) {
                throw new Error("User password MUST be longer than 9 letters");
            }
            if (details.name.length < 3) {
                throw new Error("User name MUST be longer than 2 characters");
            }
            details.password_hash = bcrypt.hashSync(password, 10);
            default_avatar(details);
            await inner.createAccount(details, "");
        },

        createRoom: async function (details) {
            is_room(details);
            await inner.createRoom(details);
        },

        updateAccount: async function (details) {
            is_user(details);
            if (details.name.length < 3) {
                throw new Error("User name MUST be longer than 2 characters");
            }
            default_avatar(details);
            await inner.updateAccount(details);
        },

        updateRoom: async function (details) {
            is_room(details);
            await inner.updateRoom(details);
        },

        removeAccount: async function (id) {
            is_string(id);
            await inner.removeSeenMarkersForUser(id);
            await inner.removeAccount(id);
        },

        removeRoom: async function (id) {
            is_string(id);
            await inner.removeSeenMarkersForRoom(id);
            await inner.removeRoom(id);
        },

        getTextForRoom: async function (uuid, segment) {
            is_string(uuid);
            is_idx(segment);
            const raw_list = await inner.getTextForRoom(uuid, segment);
            const ret = await Promise.all(raw_list.map((m) => hydrate_stored_message(m)));
            is_message_list(ret);
            return ret;
        },
        getTextRoomNewestSegment: async function (uuid) {
            is_string(uuid);
            const value = await this.getLastMessageIdx(uuid);
            if (value === null || value < 0) {
                return 0;
            }
            return Math.floor(value / 5);
        },
        addNewMessage: async function (room_id, user_id, message) {
            is_string(room_id);
            is_string(user_id);
            checker.v1_shared_message_ephemeral.check(message);

            const last_idx = await inner.getLastMessageIdx(room_id);
            const next_idx = last_idx == null ? 0 : last_idx + 1;

            const hydrated_attachments: v1_shared_upload[] = [];
            for (const att_path of message.attachment) {
                const resolved = await upload_manager.hydrate(att_path);
                if (resolved !== null) {
                    hydrated_attachments.push(resolved);
                }
            }

            const full_message: v1_shared_message_real = {
                ref: { room_id, idx: next_idx },
                text: message.text,
                url: message.url,
                user_id,
                tags: message.tags,
                attachment: hydrated_attachments,
                reply: message.reply,
                reacts: {},
                type: null,
                user_name: '',
                img: '',
                created_at: Date.now(),
                edited_at: null,
            };

            is_message(full_message);
            await inner.addNewMessage(to_stored_message(full_message));
            return full_message;
        },
        addNewPluginMessage: async function (
            type,
            room_id,
            user_name,
            image,
            text,
            url,
            attachment,
            reply,
            tags,
        ) {
            is_string(type);
            is_string(room_id);
            is_string(user_name);
            is_string(image);
            is_string(text);
            is_string_list(url);
            is_string_list(attachment);
            is_string_list(tags);

            const last_idx = await inner.getLastMessageIdx(room_id);
            const next_idx = last_idx == null ? 0 : last_idx + 1;

            const hydrated_attachments: v1_shared_upload[] = [];
            for (const att_path of attachment) {
                const resolved = await upload_manager.hydrate(att_path);
                if (resolved !== null) {
                    hydrated_attachments.push(resolved);
                }
            }

            const full_message: v1_shared_message_real = {
                ref: { room_id, idx: next_idx },
                text,
                url,
                user_id: null,
                tags,
                attachment: hydrated_attachments,
                reply,
                reacts: {},
                type,
                user_name,
                img: image,
                created_at: Date.now(),
                edited_at: null,
            };

            is_message(full_message);
            await inner.addNewMessage(to_stored_message(full_message));
            return full_message;
        },

        getLastMessageIdx: async function (id) {
            is_string(id);
            const val = await inner.getLastMessageIdx(id);
            if (val == null) { return null; }
            is_idx(val);
            return val;
        },

        updateMessage: async function (contents) {
            is_message(contents);
            await inner.updateMessage(to_stored_message(contents));
        },

        removeMessage: async function (roomid, messageid) {
            is_string(roomid);
            is_idx(messageid);
            const prev = await this.getMessage(roomid, messageid);
            await this.updateMessage({
                ref: { room_id: roomid, idx: messageid },
                text: '*Message Removed*',
                url: [],
                user_id: prev ? prev.user_id : null,
                tags: [],
                attachment: [],
                reply: [],
                reacts: {},
                type: prev ? prev.type : null,
                user_name: prev ? prev.user_name : '',
                img: '',
                created_at: prev ? prev.created_at : 0,
                edited_at: Date.now(),
            });
        },
        getSeenMarkersForUser: async function (user_id) {
            is_string(user_id);
            const ret = await inner.getSeenMarkersForUser(user_id);
            is_seen_marker_list(ret);
            return ret;
        },

        getAllSeenMarkers: async function () {
            const ret = await inner.getAllSeenMarkers();
            is_seen_marker_list(ret);
            return ret;
        },

        setSeenMarker: async function (user_id, room_id, idx) {
            is_string(user_id);
            is_string(room_id);
            is_idx(idx);
            const existing = await inner.getSeenMarkersForUser(user_id);
            const current = existing.find((m) => m.room_id === room_id);
            if (current && current.idx >= idx) {
                return;
            }
            await inner.setSeenMarker(user_id, room_id, idx);
        },

        removeSeenMarkersForUser: async function (user_id) {
            is_string(user_id);
            await inner.removeSeenMarkersForUser(user_id);
        },

        removeSeenMarkersForRoom: async function (room_id) {
            is_string(room_id);
            await inner.removeSeenMarkersForRoom(room_id);
        },


        getMessage: async function (roomid, messageid) {
            is_string(roomid);
            is_idx(messageid);
            const raw = await inner.getMessage(roomid, messageid);
            if (raw == null) {
                return null;
            }
            const ret = await hydrate_stored_message(raw);
            is_message(ret);
            return ret;
        },

        getAccountPermission: async function (userid, permission) {
            is_string(userid);
            is_string(permission);
            const user = await this.getAccountByID(userid);
            if (!user) {
                return false;
            }
            const ret = await this.getGroupPermission(user.group, permission);
            is_bool(ret);
            return ret;
        },

        getGroupPermission: async function (groupname, permission) {
            is_string(groupname);
            is_string(permission);
            const ret = await inner.getGroupPermission(groupname, permission);
            is_bool(ret);
            return ret;
        },

        getGroupPermissionList: async function (groupname) {
            is_string(groupname);
            const ret = await inner.getGroupPermissionList(groupname);
            is_string_list(ret);
            return ret;
        },

        addGroupPermission: async function (groupname, permission) {
            is_string(groupname);
            is_string(permission);
            if ((await this.getGroupPermission(groupname, permission)) === false) {

                await inner.addGroupPermission(groupname, permission);
            }
        },

        removeGroupPermission: async function (groupname, permission) {
            is_string(groupname);
            is_string(permission);
            await inner.removeGroupPermission(groupname, permission);
        },

        setAccountGroup: async function (userid, groupname) {
            is_string(userid);
            is_string(groupname);
            await inner.setAccountGroup(userid, groupname);
        },

        removeGroup: async function (groupname) {
            is_string(groupname);
            await inner.removeGroup(groupname);
        },

        createGroup: async function (groupname) {
            is_string(groupname);
            await inner.createGroup(groupname);
        },

        getGroups: async function () {
            const ret = await inner.getGroups();
            is_string_list(ret);
            return ret;
        },

        generateSignUp: async function (group, uuid) {
            is_string(group);
            is_string(uuid);
            await inner.generateSignUp(group, uuid);
        },

        expendSignUp: async function (uuid) {
            is_string(uuid);
            const ret = await inner.expendSignUp(uuid);
            if (ret == null) { return null; }
            is_string(ret);
            return ret;
        },

        setAccountPassword: async function (userid, password) {
            is_string(userid);
            is_string(password);
            if (password.length < 10) {
                throw new Error("User password MUST be longer then 9 letters");
            }
            const user = await this.getAccountByID(userid);
            if (user == null) {
                return;
            }
            user.password_hash = bcrypt.hashSync(password, 10);
            await inner.updateAccount(user);
        },

        getDeviceTrust: async function (conn_uuid) {
            is_string(conn_uuid);
            const ret = await inner.getDeviceTrust(conn_uuid);
            if (ret == null) {
                return null;
            }
            is_device_trust(ret);
            return ret;
        },

        getDevicesForUser: async function (user_id) {
            is_string(user_id);
            const ret = await inner.getDevicesForUser(user_id);
            is_device_trust_list(ret);
            return ret;
        },
        updateDeviceTrust: async function (record) {
            is_device_trust(record);
            await inner.updateDeviceTrust(record);
        },

        removeDeviceTrust: async function (conn_uuid) {
            is_string(conn_uuid);
            await inner.removeDeviceTrust(conn_uuid);
        },

        setPluginData: async function (
            plugin_name,
            key,
            value,
        ) {
            is_string(plugin_name);
            is_string(key);
            is_string(value);
            await inner.setPluginData(plugin_name, key, value);
        },

        getPluginData: async function (plugin_name, key) {
            is_string(plugin_name);
            is_string(key);
            const ret = await inner.getPluginData(plugin_name, key);
            if (ret == null) { return null; }
            is_string(ret);
            return ret;
        },

        getAllPluginData: async function (plugin_name) {
            is_string(plugin_name);
            const ret = await inner.getAllPluginData(plugin_name);
            is_plugin_data(ret);
            return ret;
        },

        deletePluginData: async function (plugin_name, key) {
            is_string(plugin_name);
            is_string(key);
            await inner.deletePluginData(plugin_name, key);
        },

        deleteAllPluginData: async function (plugin_name) {
            is_string(plugin_name);
            await inner.deleteAllPluginData(plugin_name);
        },

        exit: async function () {
            await inner.exit();
        },
    };
};
