/* eslint-disable @typescript-eslint/consistent-type-assertions */
/* eslint-disable @typescript-eslint/require-await */
import fs from 'fs';
import {
    type RoomStorage,
    type AccountStorage,
    type PermissionsStorage,
    type pluginData,
    type DeviceTrustStorage,
} from './types.ts';
import { type v1_shared_message_real } from '../protocol/iface/v1/shared.iface.ts';
import { type StorageInterface } from './interface.ts';

interface internalStorage {
    rooms: RoomStorage[];
    accounts: AccountStorage[];
    deviceTrust: DeviceTrustStorage[];
    signUp: signUps;
    messages: RoomMessages;
    permissions: PermissionsStorage;
    plugin: plugins;
}

export interface RoomMessages {
    [key: string]: v1_shared_message_real[];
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
        rooms: new Array<RoomStorage>(),
        accounts: new Array<AccountStorage>(),
        deviceTrust: new Array<DeviceTrustStorage>(),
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

    const jsonstorage: StorageInterface = {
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
            const user = await this.getAccountByID(userid);
            if (user) {
                const idx = storage.accounts.indexOf(user);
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
            if (!(message.room_id in storage.messages)) {
                storage.messages[message.room_id] = [];
            }
            storage.messages[message.room_id].push(message);
            await save();
        },

        getLastMessageIdx: async function (roomid) {
            if (!(roomid in storage.messages)) {
                storage.messages[roomid] = [];
            }
            return storage.messages[roomid].length - 1;
        },

        updateMessage: async function (contents) {
            if (contents.idx === null) {
                throw new Error("Invalid idx in messageUpdate");
            }
            storage.messages[contents.room_id][contents.idx] = contents;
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
