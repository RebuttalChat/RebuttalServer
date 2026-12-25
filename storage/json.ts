/* eslint-disable @typescript-eslint/consistent-type-assertions */
/* eslint-disable @typescript-eslint/require-await */
import fs from 'fs';
import {
    type RoomStorage,
    type AccountStorage,
    type PermissionsStorage,
    type pluginData,
    type DeviceTrustStorage,
    type SeenMarkerStorage,
    type StoredMessage,
} from './types.ts';
import {
    type v1_shared_message_reference,
} from '../protocol/iface/v1/shared.iface.ts';
import { type BackendStorageInterface } from './interface.ts';


const current_schema_version = 1;

interface internalStorage {
    schema_version?: number;
    rooms: RoomStorage[];
    accounts: AccountStorage[];
    deviceTrust: DeviceTrustStorage[];
    seenMarkers: SeenMarkerStorage[];
    signUp: signUps;
    messages: RoomMessages;
    permissions: PermissionsStorage;
    plugin: plugins;
}

export interface RoomMessages {
    [key: string]: StoredMessage[];
}


export interface signUps {
    [key: string]: string;
}

export interface permissions {
    [key: string]: string[];
}

export interface plugins {
    [key: string]: pluginData;
}

export async function jsonstorage(file_name: string | null) {
    let storage = {
        schema_version: current_schema_version,
        rooms: new Array<RoomStorage>(),
        accounts: new Array<AccountStorage>(),
        deviceTrust: new Array<DeviceTrustStorage>(),
        seenMarkers: new Array<SeenMarkerStorage>(),
        signUp: {},
        messages: {} as RoomMessages,
        permissions: {},
        plugin: {},
    } as internalStorage

    if (file_name) {
        if (fs.existsSync(file_name)) {
            storage = JSON.parse(
                fs.readFileSync(file_name).toString(),
            ) as internalStorage;
        } else {
            console.log("No file");
        }
    }
    const save = async function () {
        if (file_name !== null) {
            fs.writeFileSync(
                file_name,
                JSON.stringify(storage),
            );
        }
    };
    const current_version = storage.schema_version ?? 0;

    if (current_version < 1) {
        if (!Array.isArray(storage.deviceTrust)) {
            storage.deviceTrust = [];
        }

        if (!Array.isArray(storage.seenMarkers)) {
            storage.seenMarkers = [];
        }

        if (storage.messages) {
            for (const [room_id, msgs] of Object.entries(storage.messages)) {
                if (!Array.isArray(msgs)) continue;
                storage.messages[room_id] = msgs.map((raw_msg, array_idx) => {
                    const legacy = raw_msg as unknown as Record<string, unknown>;
                    if (legacy.ref && !('room_id' in legacy)) {
                        return raw_msg;
                    }

                    const resolved_room_id =
                        typeof legacy.room_id === 'string' ? legacy.room_id : room_id;
                    const resolved_idx =
                        typeof legacy.idx === 'number' ? legacy.idx : array_idx;

                    const legacy_url =
                        typeof legacy.url === 'string' && legacy.url.length > 0
                            ? [legacy.url]
                            : Array.isArray(legacy.url)
                                ? (legacy.url as string[])
                                : [];

                    const has_user = legacy.user_id !== null && legacy.user_id !== undefined;
                    const legacy_img = typeof legacy.img === 'string' ? legacy.img : '';
                    const attachments: string[] = Array.isArray(legacy.attachment)
                        ? (legacy.attachment as unknown[])
                            .map((item) => {
                                if (typeof item === 'string') return item;
                                if (item && typeof item === 'object') {
                                    const rec = item as Record<string, unknown>;
                                    if (typeof rec.path === 'string') return rec.path;
                                    if (typeof rec.url === 'string') return rec.url;
                                }
                                return '';
                            })
                            .filter((p) => p.length > 0)
                        : has_user && legacy_img.length > 0
                            ? [legacy_img]
                            : [];

                    return {
                        ref: { room_id: resolved_room_id, idx: resolved_idx },
                        text: typeof legacy.text === 'string' ? legacy.text : '',
                        url: legacy_url,
                        user_id: has_user ? (legacy.user_id as string) : null,
                        tags: Array.isArray(legacy.tags) ? (legacy.tags as string[]) : [],
                        attachment: attachments,
                        reply: Array.isArray(legacy.reply)
                            ? (legacy.reply as v1_shared_message_reference[])
                            : [],
                        reacts:
                            legacy.reacts && typeof legacy.reacts === 'object'
                                ? (legacy.reacts as Record<string, string>)
                                : {},
                        type: typeof legacy.type === 'string' ? legacy.type : null,
                        user_name: typeof legacy.user_name === 'string' ? legacy.user_name : '',
                        img: has_user ? '' : legacy_img,
                        created_at: typeof legacy.created_at === 'number' ? legacy.created_at : 0,
                        edited_at: typeof legacy.edited_at === 'number' ? legacy.edited_at : null,
                    } as StoredMessage;

                });
            }
        }

        storage.schema_version = current_schema_version;
        await save();
    }

    const jsonstorage: BackendStorageInterface = {
        getRoomByID: async function (roomid) {
            let retroom = null;
            for (const room of storage.rooms) {
                if (room.id == roomid) {
                    retroom = room;
                }
            }
            return retroom;
        },

        getAccountByLogin: async function (email, _password) {
            for (const user of storage.accounts) {
                if (!user.password_hash || user.password_hash.length < 2) {
                    continue;
                }
                if (user.email == email) {
                    return user;
                }
            }
            return null;
        },

        getAccountByID: async function (userid) {
            let retuser = null;
            for (const user of storage.accounts) {
                if (user.id === userid) {
                    retuser = user;
                }
            }
            return retuser;
        },
        getAllRooms: async function () {
            return storage.rooms;
        },

        getAllAccounts: async function () {
            return storage.accounts;
        },

        createAccount: async function (details: AccountStorage, _password: string) {
            storage.accounts.push(details);
            await save();
        },

        createRoom: async function (details) {
            storage.rooms.push(details);
            await save();
        },

        updateAccount: async function (details) {
            const idx = storage.accounts.findIndex((u) => u.id === details.id);
            if (idx !== -1) {
                storage.accounts[idx] = details;
            } else {
                storage.accounts.push(details);
            }
            await save();
        },

        updateRoom: async function (details) {
            await this.removeRoom(details.id);
            storage.rooms.push(details);
            await save();
        },

        removeAccount: async function (userid) {
            const idx = storage.accounts.findIndex((a) => a.id === userid);
            if (idx !== -1) {
                storage.accounts.splice(idx, 1);
                storage.deviceTrust = storage.deviceTrust.filter((d) => d.user_id !== userid);
                await save();
            }
        },

        getDeviceTrust: async function (conn_uuid) {
            return storage.deviceTrust.find((d) => d.conn_uuid === conn_uuid) ?? null;
        },

        getDevicesForUser: async function (user_id) {
            return storage.deviceTrust.filter((d) => d.user_id === user_id);
        },

        updateDeviceTrust: async function (record) {
            const idx = storage.deviceTrust.findIndex((d) => d.conn_uuid === record.conn_uuid);
            if (idx !== -1) {
                storage.deviceTrust[idx] = record;
            } else {
                storage.deviceTrust.push(record);
            }
            await save();
        },

        removeDeviceTrust: async function (conn_uuid) {
            const idx = storage.deviceTrust.findIndex((d) => d.conn_uuid === conn_uuid);
            if (idx !== -1) {
                storage.deviceTrust.splice(idx, 1);
                await save();
            }
        },

        getSeenMarkersForUser: async function (user_id) {
            return storage.seenMarkers.filter((m) => m.user_id === user_id);
        },

        getAllSeenMarkers: async function () {
            return storage.seenMarkers;
        },

        setSeenMarker: async function (user_id, room_id, idx) {
            const existing = storage.seenMarkers.find(
                (m) => m.user_id === user_id && m.room_id === room_id,
            );
            if (existing) {
                existing.idx = idx;
            } else {
                storage.seenMarkers.push({ user_id, room_id, idx });
            }
            await save();
        },

        removeSeenMarkersForUser: async function (user_id) {
            storage.seenMarkers = storage.seenMarkers.filter((m) => m.user_id !== user_id);
            await save();
        },

        removeSeenMarkersForRoom: async function (room_id) {
            storage.seenMarkers = storage.seenMarkers.filter((m) => m.room_id !== room_id);
            await save();
        },

        removeRoom: async function (roomid) {
            const room = await this.getRoomByID(roomid);
            if (room) {
                const idx = storage.rooms.indexOf(room);
                storage.rooms.splice(idx, 1);
                await save();
            }
        },

        getTextForRoom: async function (uuid, segment) {
            const start = segment * 5;
            const end = (segment + 1) * 5;
            if (!(uuid in storage.messages)) {
                return [];
            }
            return storage.messages[uuid].slice(start, end);
        },

        getTextRoomNewestSegment: async function (_uuid) {
            throw new Error("unimplemented");
        },

        addNewMessage: async function (message) {
            const room_id = message.ref.room_id;
            if (!(room_id in storage.messages)) {
                storage.messages[room_id] = [];
            }
            storage.messages[room_id].push(message);
            await save();
        },

        getLastMessageIdx: async function (roomid) {
            if (!(roomid in storage.messages)) {
                storage.messages[roomid] = [];
            }
            return storage.messages[roomid].length - 1;
        },

        updateMessage: async function (contents) {
            const { room_id, idx } = contents.ref;
            if (!(room_id in storage.messages) || !(idx in storage.messages[room_id])) {
                throw new Error(`Invalid message ref in updateMessage: ${room_id}:${idx}`);
            }
            storage.messages[room_id][idx] = contents;
            await save();
        },

        removeMessage: async function (_roomid, _messageid) {
            throw new Error("unimplemented");
        },

        getMessage: async function (roomid, messageid) {
            if (!(roomid in storage.messages)) {
                return null;
            }
            if (!(messageid in storage.messages[roomid])) {
                return null;
            }
            return storage.messages[roomid][messageid];
        },

        getAccountPermission: async function (userid, permission) {
            const user = await this.getAccountByID(userid);
            if (!user) {
                return false;
            }
            return await this.getGroupPermission(user.group, permission);
        },

        getGroupPermission: async function (groupname, permission) {
            let perm_list = storage.permissions[groupname];
            if (perm_list == undefined) {
                perm_list = storage.permissions[groupname] = [];
            }
            if (perm_list.indexOf(permission) > -1) {
                return true;
            }
            return false;
        },

        getGroupPermissionList: async function (groupname) {
            if (!(groupname in storage.permissions)) {
                return [];
            }
            return storage.permissions[groupname];
        },

        addGroupPermission: async function (groupname, permission) {
            if (!(groupname in storage.permissions)) {
                storage.permissions[groupname] = [];
            }
            const perm_list = storage.permissions[groupname];
            if (perm_list.indexOf(permission) == -1) {
                perm_list.push(permission);
                storage.permissions[groupname] = perm_list;
                await save();
            }
        },

        removeGroupPermission: async function (groupname, permission) {
            const perm_list = storage.permissions[groupname];
            storage.permissions[groupname] = perm_list.filter(
                (p) => p !== permission,
            );
            await save();
        },

        setAccountGroup: async function (userid, groupname) {
            const account = await this.getAccountByID(userid);
            if (account) {
                account.group = groupname;
                await this.updateAccount(account);
            }
        },

        removeGroup: async function (groupname) {
            delete storage.permissions[groupname];
        },

        createGroup: async function (groupname) {
            storage.permissions[groupname] = [];
        },

        getGroups: async function () {
            return Object.keys(storage.permissions);
        },

        generateSignUp: async function (group, uuid) {
            storage.signUp[uuid] = group;
            await save();
        },

        expendSignUp: async function (uuid) {
            if (uuid in storage.signUp) {
                const group = storage.signUp[uuid];
                delete storage.signUp[uuid];
                await save();
                return group;
            }
            return null;
        },

        setAccountPassword: async function (_userid, _password) {
            throw new Error("Unimplemented");
        },

        setPluginData: async function (
            plugin_name,
            key,
            value,
        ) {
            if (!(plugin_name in storage.plugin)) {
                storage.plugin[plugin_name] = {};
            }
            storage.plugin[plugin_name][key] = value;
            await save();
        },

        getPluginData: async function (plugin_name, key) {
            if (!(plugin_name in storage.plugin)) {
                return null;
            }
            if (!(key in storage.plugin[plugin_name])) {
                return null;
            }
            return storage.plugin[plugin_name][key];
        },

        getAllPluginData: async function (plugin_name) {
            if (!(plugin_name in storage.plugin)) {
                return {};
            }
            return storage.plugin[plugin_name];
        },

        deletePluginData: async function (plugin_name, key) {
            if (!(plugin_name in storage.plugin)) {
                return;
            }
            delete storage.plugin[plugin_name][key];
            await save();
        },

        deleteAllPluginData: async function (plugin_name) {
            storage.plugin[plugin_name] = {};
            await save();
        },

        exit: async function () {
            await save();
        },

    }
    return jsonstorage;
};
